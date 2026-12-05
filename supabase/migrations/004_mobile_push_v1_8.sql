-- Level H v1.8. Apply after v1.7. Does not replace any booking, billing or session functions.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS vault;
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;
CREATE TABLE IF NOT EXISTS public.mobile_push_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 admin_id uuid NOT NULL REFERENCES public.admin_profiles(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE CHECK(length(endpoint) BETWEEN 20 AND 2048),
 p256dh text NOT NULL CHECK(length(p256dh)=87),
 auth_key text NOT NULL CHECK(length(auth_key)=22),
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS mobile_push_admin_idx ON public.mobile_push_devices(admin_id);
CREATE TABLE IF NOT EXISTS public.mobile_push_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 device_id uuid NOT NULL REFERENCES public.mobile_push_devices(id) ON DELETE CASCADE,
 event_kind text NOT NULL CHECK(event_kind IN ('session_end','new_booking')),
 event_id uuid NOT NULL,
 console_id smallint NOT NULL CHECK(console_id IN (1,2)),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 next_attempt timestamptz NOT NULL DEFAULT clock_timestamp(),
 attempts integer NOT NULL DEFAULT 0,
 lease_token uuid,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent','failed')),
 UNIQUE(device_id,event_kind,event_id)
);
CREATE INDEX IF NOT EXISTS mobile_push_pending_idx ON public.mobile_push_outbox(next_attempt) WHERE state='pending';
ALTER TABLE public.mobile_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_push_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_push_devices,public.mobile_push_outbox FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.mobile_push_devices,public.mobile_push_outbox TO service_role;

-- Enqueue only. No network call or new scheduler logic inside booking transactions.
CREATE OR REPLACE FUNCTION public.mobile_push_enqueue() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_kind text;
BEGIN
 IF TG_TABLE_NAME='bookings' THEN
   IF NEW.source<>'online' OR NEW.status<>'reserved' THEN RETURN NEW; END IF;
   v_kind:='new_booking';
 ELSE
   IF NEW.ended_at IS NULL THEN RETURN NEW; END IF;
   IF TG_OP='UPDATE' THEN
     IF OLD.ended_at IS NOT NULL THEN RETURN NEW; END IF;
   END IF;
   v_kind:='session_end';
 END IF;
 INSERT INTO public.mobile_push_outbox(device_id,event_kind,event_id,console_id)
 SELECT d.id,v_kind,NEW.id,NEW.console_id FROM public.mobile_push_devices d
 ON CONFLICT(device_id,event_kind,event_id) DO NOTHING;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mobile_push_new_booking ON public.bookings;
CREATE TRIGGER mobile_push_new_booking AFTER INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.mobile_push_enqueue();
DROP TRIGGER IF EXISTS mobile_push_session_end ON public.gaming_sessions;
CREATE TRIGGER mobile_push_session_end AFTER INSERT OR UPDATE OF ended_at ON public.gaming_sessions FOR EACH ROW EXECUTE FUNCTION public.mobile_push_enqueue();

-- Lease jobs to one worker at a time. Retry a crashed worker after 90 seconds.
CREATE OR REPLACE FUNCTION public.mobile_push_claim(p_limit integer DEFAULT 8)
RETURNS TABLE(id uuid,lease_token uuid,device_id uuid,event_kind text,event_id uuid,console_id smallint,attempts integer,endpoint text,p256dh text,auth_key text)
LANGUAGE sql SET search_path=public,pg_temp AS $$
 WITH picked AS (
   SELECT o.id FROM public.mobile_push_outbox o WHERE o.state='pending'
     AND o.next_attempt<=clock_timestamp() AND o.attempts<5 AND o.created_at>clock_timestamp()-interval '10 minutes'
   ORDER BY o.created_at,o.id LIMIT greatest(1,least(coalesce(p_limit,8),8)) FOR UPDATE SKIP LOCKED
 ), claimed AS (
   UPDATE public.mobile_push_outbox o SET attempts=o.attempts+1,lease_token=gen_random_uuid(),next_attempt=clock_timestamp()+interval '90 seconds'
   FROM picked p WHERE o.id=p.id RETURNING o.*
 )
 SELECT c.id,c.lease_token,c.device_id,c.event_kind,c.event_id,c.console_id,c.attempts,d.endpoint,d.p256dh,d.auth_key
 FROM claimed c JOIN public.mobile_push_devices d ON d.id=c.device_id;
$$;

-- Sign only a short-lived timestamp, not the actual shared secret, in the HTTP queue.
-- Set secret "levelh_mobile_push_dispatch" in Supabase Vault before activating this job.
CREATE OR REPLACE FUNCTION public.mobile_push_dispatch_tick() RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE v_secret text; v_ts text; v_signature text;
BEGIN
 UPDATE public.mobile_push_outbox o SET state='failed',lease_token=NULL
 WHERE o.state='pending' AND o.next_attempt<=clock_timestamp()
 AND (o.attempts>=5 OR o.created_at<=clock_timestamp()-interval '10 minutes');
 DELETE FROM public.mobile_push_outbox o WHERE o.created_at<clock_timestamp()-interval '7 days';
 IF NOT EXISTS(SELECT 1 FROM public.mobile_push_outbox o WHERE o.state='pending' AND o.next_attempt<=clock_timestamp()) THEN RETURN; END IF;
 SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name='levelh_mobile_push_dispatch' LIMIT 1;
 IF v_secret IS NULL OR length(v_secret)<32 THEN RETURN; END IF;
 v_ts:=floor(extract(epoch FROM clock_timestamp()))::bigint::text;
 v_signature:=encode(hmac(convert_to('levelh-mobile-v1:'||v_ts,'UTF8'),convert_to(v_secret,'UTF8'),'sha256'),'hex');
 PERFORM net.http_post(url:='https://level-h-gaming-lounge-hlb5.netlify.app/api/internal/mobile-push',
   headers:=jsonb_build_object('Content-Type','application/json','X-LevelH-Timestamp',v_ts,'X-LevelH-Signature',v_signature),
   body:='{}'::jsonb,timeout_milliseconds:=20000);
END $$;
REVOKE ALL ON FUNCTION public.mobile_push_enqueue(),public.mobile_push_claim(integer),public.mobile_push_dispatch_tick() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mobile_push_claim(integer) TO service_role;
-- Separate job, existing levelh-timed-sessions-v15 remains untouched.
SELECT cron.schedule('levelh-mobile-push-v18','15 seconds','SELECT public.mobile_push_dispatch_tick()');
NOTIFY pgrst,'reload schema';
COMMIT;
