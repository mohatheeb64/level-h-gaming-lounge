-- Level H v2.5. Requires v2.4.1 (008) and existing timed-session migrations.
-- One current or future closure. No bookings, payments, or schedules are deleted.
BEGIN;
SELECT public.lock_arena();
CREATE TABLE IF NOT EXISTS public.cafe_closure (
  id integer PRIMARY KEY CHECK (id=1),
  start_at timestamptz NOT NULL,
  end_at timestamptz,
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 300),
  CHECK (end_at IS NULL OR end_at>start_at)
);
ALTER TABLE public.cafe_closure ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cafe_closure FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cafe_closure TO service_role;
-- Half-open ranges allow a session to finish exactly at closing, or start at reopening.
CREATE OR REPLACE FUNCTION public.assert_cafe_open(p_start timestamptz,p_end timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cafe_closure c WHERE
     tstzrange(c.start_at,c.end_at,'[)') && tstzrange(p_start,p_end,'[)')) THEN
    RAISE EXCEPTION 'CAFE_CLOSED';
  END IF;
END $$;
-- A final write guard covers online reservations, both room holds and walk-ins.
-- Existing status-only updates, end-session billing and cancellations are untouched.
CREATE OR REPLACE FUNCTION public.guard_cafe_closure_booking() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.status IN ('reserved','active') THEN
    PERFORM public.lock_arena();
    PERFORM public.assert_cafe_open(NEW.start_at,NEW.end_at);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_guard_cafe_closure ON public.bookings;
CREATE TRIGGER bookings_guard_cafe_closure BEFORE INSERT OR UPDATE OF start_at,end_at ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_cafe_closure_booking();
-- Preserve v2.4 duration validation and report closure before checking station availability.
CREATE OR REPLACE FUNCTION public.check_availability(p_date date,p_time time,p_duration integer)
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s1 timestamptz; e1 timestamptz; n integer;
BEGIN
 IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 360 OR p_duration % 30 <> 0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 PERFORM public.lock_arena();
 PERFORM public.sync_timed_sessions();
 SELECT s,e INTO s1,e1 FROM public.slot_bounds(p_date,p_time,p_duration);
 PERFORM public.assert_cafe_open(s1,e1);
 SELECT count(*) INTO n FROM public.free_consoles(s1,e1);
 RETURN n;
END $$;
-- Only a verified admin's server action can invoke this service-role-only RPC.
-- Preview and save use the same check; save rechecks under the arena lock.
-- Do not cancel or auto-end existing bookings: require staff to resolve conflicts.
CREATE OR REPLACE FUNCTION public.manage_cafe_closure(p_mode text,p_start timestamp,p_end timestamp,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_zone text; v_now timestamptz; v_start timestamptz; v_end timestamptz; v_count integer; v_conflicts jsonb;
BEGIN
 PERFORM public.lock_arena();
 IF p_mode='reopen' THEN
   DELETE FROM public.cafe_closure WHERE id=1;
   RETURN jsonb_build_object('saved',true,'count',0,'conflicts','[]'::jsonb);
 END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('preview','save') OR p_reason IS NULL OR char_length(trim(p_reason)) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'INVALID_CLOSURE'; END IF;
 SELECT timezone INTO STRICT v_zone FROM public.cafe_settings WHERE id=1;
 v_now:=clock_timestamp();
 v_start:=coalesce(p_start AT TIME ZONE v_zone,v_now);
 v_end:=p_end AT TIME ZONE v_zone;
 IF (p_start IS NOT NULL AND ((v_start AT TIME ZONE v_zone)<>p_start OR v_start<v_now))
    OR (p_end IS NOT NULL AND ((v_end AT TIME ZONE v_zone)<>p_end OR v_end<=v_start)) THEN RAISE EXCEPTION 'INVALID_CLOSURE_TIME'; END IF;
 SELECT count(*) INTO v_count FROM public.bookings b
 WHERE b.status IN ('reserved','active') AND (b.room_booking_id IS NULL OR b.id=b.room_booking_id)
 AND tstzrange(b.start_at,b.end_at,'[)') && tstzrange(v_start,v_end,'[)');
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO v_conflicts FROM (
   SELECT b.reference,b.customer_name,b.start_at,b.end_at,b.status,b.console_id,(b.room_booking_id IS NOT NULL) AS room
   FROM public.bookings b WHERE b.status IN ('reserved','active') AND (b.room_booking_id IS NULL OR b.id=b.room_booking_id)
   AND tstzrange(b.start_at,b.end_at,'[)') && tstzrange(v_start,v_end,'[)') ORDER BY b.start_at LIMIT 20
 ) q;
 IF p_mode='save' AND v_count=0 THEN
   INSERT INTO public.cafe_closure(id,start_at,end_at,reason) VALUES(1,v_start,v_end,trim(p_reason))
   ON CONFLICT(id) DO UPDATE SET start_at=EXCLUDED.start_at,end_at=EXCLUDED.end_at,reason=EXCLUDED.reason;
   RETURN jsonb_build_object('saved',true,'count',0,'conflicts',v_conflicts);
 END IF;
 RETURN jsonb_build_object('saved',false,'count',v_count,'conflicts',v_conflicts);
END $$;
DROP TRIGGER IF EXISTS cafe_closure_revision ON public.cafe_closure;
CREATE TRIGGER cafe_closure_revision AFTER INSERT OR UPDATE OR DELETE ON public.cafe_closure
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_revision();
REVOKE ALL ON FUNCTION public.assert_cafe_open(timestamptz,timestamptz), public.guard_cafe_closure_booking(), public.manage_cafe_closure(text,timestamp,timestamp,text), public.check_availability(date,time,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_cafe_open(timestamptz,timestamptz), public.guard_cafe_closure_booking(), public.manage_cafe_closure(text,timestamp,timestamp,text), public.check_availability(date,time,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
