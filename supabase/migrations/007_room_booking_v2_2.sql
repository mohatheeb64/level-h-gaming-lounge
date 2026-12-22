-- Level H v2.2: direct whole-room booking. Requires v2.1 package pricing, v1.7 early ending, v1.8 push and v1.9 reports.
-- Pause traffic, back up database, run once before deploying matching application.
BEGIN;
SELECT public.lock_arena();
LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE;
-- Both rows use existing per-console exclusion/active constraints. Only the primary owns a session and payment.
ALTER TABLE public.bookings ADD COLUMN room_booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE;
ALTER TABLE public.bookings ADD CONSTRAINT room_booking_shape CHECK (
 room_booking_id IS NULL OR (source='online' AND end_at IS NOT NULL AND end_at=start_at+interval '1 hour'
 AND joysticks=4 AND ((console_id=1 AND id=room_booking_id) OR (console_id=2 AND id<>room_booking_id))));
CREATE UNIQUE INDEX bookings_room_station_unique ON public.bookings(room_booking_id,console_id) WHERE room_booking_id IS NOT NULL;
-- Keep room membership and its agreed schedule immutable. The internal second row is never a separate customer bill.
CREATE FUNCTION public.guard_room_booking() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.room_booking_id IS DISTINCT FROM OLD.room_booking_id OR (OLD.room_booking_id IS NOT NULL AND
 (NEW.id IS DISTINCT FROM OLD.id OR NEW.console_id IS DISTINCT FROM OLD.console_id OR NEW.source IS DISTINCT FROM OLD.source
 OR NEW.start_at IS DISTINCT FROM OLD.start_at OR NEW.end_at IS DISTINCT FROM OLD.end_at)) THEN
  RAISE EXCEPTION 'ROOM_BOOKING_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bookings_room_guard BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.guard_room_booking();
CREATE FUNCTION public.mirror_room_status() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.room_booking_id=NEW.id AND NEW.status IS DISTINCT FROM OLD.status THEN
   UPDATE public.bookings SET status=NEW.status WHERE room_booking_id=NEW.id AND id<>NEW.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'ROOM_HOLD_MISSING'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bookings_room_status AFTER UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.mirror_room_status();
-- Deferred pair invariant: the primary and secondary hold must coexist with identical boundaries and status.
-- A full group deletion is allowed for existing administrative cleanup workflows.
CREATE FUNCTION public.check_room_pair() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_group uuid; v_primary public.bookings%rowtype; v_secondary public.bookings%rowtype;
BEGIN
 IF TG_OP='DELETE' THEN v_group:=OLD.room_booking_id; ELSE v_group:=NEW.room_booking_id; END IF;
 IF v_group IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE room_booking_id=v_group) THEN RETURN NULL; END IF;
 SELECT * INTO v_primary FROM public.bookings WHERE room_booking_id=v_group AND id=v_group AND console_id=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'ROOM_PRIMARY_MISSING'; END IF;
 SELECT * INTO v_secondary FROM public.bookings WHERE room_booking_id=v_group AND id<>v_group AND console_id=2;
 IF NOT FOUND OR v_primary.start_at IS DISTINCT FROM v_secondary.start_at OR v_primary.end_at IS DISTINCT FROM v_secondary.end_at
 OR v_primary.status IS DISTINCT FROM v_secondary.status OR v_primary.hourly_rate<>1500 OR v_secondary.hourly_rate<>1500 THEN
   RAISE EXCEPTION 'ROOM_HOLD_MISMATCH';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER bookings_room_pair AFTER INSERT OR UPDATE OR DELETE ON public.bookings
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_room_pair();
CREATE FUNCTION public.guard_room_session() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.bookings b WHERE b.id=NEW.booking_id AND b.room_booking_id IS NOT NULL
 AND (b.id<>b.room_booking_id OR NEW.console_id<>1)) THEN RAISE EXCEPTION 'ROOM_PRIMARY_SESSION_ONLY'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gaming_sessions_room_guard BEFORE INSERT OR UPDATE OF booking_id,console_id ON public.gaming_sessions
 FOR EACH ROW EXECUTE FUNCTION public.guard_room_session();
CREATE OR REPLACE FUNCTION public.set_booking_rate() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_minutes numeric; v_price numeric;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.room_booking_id IS NOT NULL THEN
      NEW.hourly_rate := 1500;
      RETURN NEW;
    END IF;
    v_minutes := extract(epoch FROM (NEW.end_at-NEW.start_at))/60;
    IF NEW.joysticks NOT IN (1,2,4) OR NEW.joysticks IS NULL
       OR v_minutes IS NULL OR v_minutes NOT IN (30,60) THEN
      RAISE EXCEPTION 'INVALID_PACKAGE';
    END IF;
    v_price := CASE NEW.joysticks
      WHEN 1 THEN CASE v_minutes WHEN 30 THEN 350 WHEN 60 THEN 500 END
      WHEN 2 THEN CASE v_minutes WHEN 30 THEN 450 WHEN 60 THEN 700 END
      WHEN 4 THEN CASE v_minutes WHEN 30 THEN 650 WHEN 60 THEN 1000 END
    END;
    -- Store the effective rate for this specific package, not the advertised 60-minute rate.
    -- All six package rates convert exactly to two decimal places.
    NEW.hourly_rate := v_price * 60 / v_minutes;
  ELSIF NEW.joysticks IS DISTINCT FROM OLD.joysticks
     OR NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
    RAISE EXCEPTION 'BOOKING_RATE_IMMUTABLE';
  END IF;
  RETURN NEW;
END $$;
create or replace function public.sync_timed_sessions() returns integer
language plpgsql set search_path=public,pg_temp as $$
declare t timestamptz; r record; v_booking public.bookings%rowtype; sid uuid; due numeric; changed integer:=0;
begin
  perform public.lock_arena();
  t:=clock_timestamp();
  -- Finish old sessions FIRST, so adjacent reservations can start on the same console.
  for r in select s.id, s.booking_id, s.started_at, b.end_at, b.hourly_rate
    from public.gaming_sessions s join public.bookings b on b.id=s.booking_id
    where s.ended_at is null and b.status='active' and b.end_at<=t
    order by b.end_at, s.id
  loop
    due:=round(r.hourly_rate*extract(epoch from (r.end_at-r.started_at))/3600,2);
    update public.gaming_sessions set ended_at=r.end_at,total_due=due where id=r.id;
    update public.bookings set status='completed' where id=r.booking_id;
    insert into public.payments(session_id,amount,status) values(r.id,due,'unpaid');
    changed:=changed+1;
  end loop;
  -- After downtime, process missed online slots chronologically, including fully elapsed ones.
  for v_booking in select * from public.bookings where source='online' and status='reserved' and start_at<=t and (room_booking_id is null or id=room_booking_id) order by start_at,id
  loop
    if exists(select 1 from public.gaming_sessions where console_id=v_booking.console_id and ended_at is null) then
      raise exception 'TIMED_SESSION_CONFLICT';
    end if;
    if v_booking.end_at<=t then
      due:=round(v_booking.hourly_rate*extract(epoch from (v_booking.end_at-v_booking.start_at))/3600,2);
      insert into public.gaming_sessions(booking_id,console_id,started_at,ended_at,total_due)
        values(v_booking.id,v_booking.console_id,v_booking.start_at,v_booking.end_at,due) returning id into sid;
      update public.bookings set status='completed' where id=v_booking.id;
      insert into public.payments(session_id,amount,status) values(sid,due,'unpaid');
    else
      update public.bookings set status='active' where id=v_booking.id;
      insert into public.gaming_sessions(booking_id,console_id,started_at) values(v_booking.id,v_booking.console_id,v_booking.start_at);
    end if;
    changed:=changed+1;
  end loop;
  return changed;
end $$;
create or replace function public.cancel_booking(p_id uuid) returns void language plpgsql set search_path=public,pg_temp as $$ begin perform public.lock_arena(); perform public.sync_timed_sessions(); update public.bookings set status='cancelled' where id=p_id and (room_booking_id is null or id=room_booking_id) and status='reserved' and start_at>clock_timestamp(); if not found then raise exception 'INVALID_STATUS'; end if; end $$;
create or replace function public.lookup_booking(p_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$ begin perform public.sync_timed_sessions(); return (select jsonb_build_object('reference',b.reference,'console',case when b.room_booking_id is not null then 'Entire room · PS5 1 + PS5 2' else 'PS5 '||b.console_id end,'room',b.room_booking_id is not null,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2),'actual_due',s.total_due,'payment_status',p.status) from public.bookings b left join public.gaming_sessions s on s.booking_id=b.id left join public.payments p on p.session_id=s.id where b.token_hash=p_hash and (b.room_booking_id is null or b.id=b.room_booking_id)); end $$;
create or replace function public.console_snapshot() returns jsonb language plpgsql set search_path=public,pg_temp as $$ begin perform public.sync_timed_sessions(); return (select jsonb_agg(jsonb_build_object('id',c.id,'status',case when exists(select 1 from public.bookings b where b.console_id=c.id and b.status='active') then 'occupied' when exists(select 1 from public.bookings b where b.console_id=c.id and b.status='reserved' and b.start_at<=now() and b.end_at>now()) then 'reserved' else 'available' end) order by c.id) from public.consoles c); end $$;
create or replace function public.reserve_booking(p_date date,p_time time,p_duration integer,p_joysticks integer,p_name text,p_phone text,p_token_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$ declare s1 timestamptz;e1 timestamptz;c smallint;b public.bookings%rowtype; begin perform public.lock_arena(); perform public.sync_timed_sessions(); if p_joysticks is null or p_joysticks not in(1,2,3,4) or p_name is null or length(trim(p_name)) not between 2 and 100 or p_phone is null or p_phone !~ '^[+0-9 ()-]{7,20}$' or length(regexp_replace(p_phone,'[^0-9]','','g'))<7 or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_CUSTOMER'; end if; select * into b from public.bookings where token_hash=p_token_hash; if found then if b.room_booking_id is not null then raise exception 'INVALID_PACKAGE'; end if; return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2)); end if; select s,e into s1,e1 from public.slot_bounds(p_date,p_time,p_duration); select x into c from public.free_consoles(s1,e1) x limit 1; if c is null then raise exception 'TIME_UNAVAILABLE'; end if; insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) values(c,'online',trim(p_name),trim(p_phone),s1,e1,p_joysticks,p_token_hash) returning * into b; return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*p_duration/60,2)); exception when exclusion_violation or unique_violation then raise exception 'TIME_UNAVAILABLE'; end $$;
-- Dedicated RPC: no client-supplied price, console or joystick selection.
CREATE FUNCTION public.reserve_room(p_date date,p_time time,p_duration integer,p_name text,p_phone text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_id uuid:=gen_random_uuid(); v_existing public.bookings%rowtype; v_start timestamptz; v_end timestamptz;
BEGIN
 PERFORM public.lock_arena();
 PERFORM public.sync_timed_sessions();
 IF p_duration IS DISTINCT FROM 60 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 100 OR p_phone IS NULL OR p_phone !~ '^[+0-9 ()-]{7,20}$'
 OR length(regexp_replace(p_phone,'[^0-9]','','g'))<7 OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
   RAISE EXCEPTION 'INVALID_CUSTOMER';
 END IF;
 SELECT * INTO v_existing FROM public.bookings WHERE token_hash=p_token_hash;
 IF FOUND THEN
   IF v_existing.room_booking_id IS DISTINCT FROM v_existing.id THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
   RETURN public.lookup_booking(p_token_hash);
 END IF;
 SELECT s,e INTO v_start,v_end FROM public.slot_bounds(p_date,p_time,p_duration);
 IF (SELECT count(*) FROM public.free_consoles(v_start,v_end))<>2 THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE'; END IF;
 -- Insert the primary, then the internal hold. The shared lock and existing exclusions protect both inserts.
 -- A failure in either insert rolls back the entire operation, including notification enqueue.
 INSERT INTO public.bookings(id,room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash)
 VALUES(v_id,v_id,1,'online',trim(p_name),trim(p_phone),v_start,v_end,4,p_token_hash);
 INSERT INTO public.bookings(room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash)
 VALUES(v_id,2,'online',trim(p_name),trim(p_phone),v_start,v_end,4,replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''));
 RETURN public.lookup_booking(p_token_hash);
EXCEPTION WHEN exclusion_violation OR unique_violation THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE';
END $$;
-- Treat console 0 in the internal push queue as an entire-room notification, not a third console.
ALTER TABLE public.mobile_push_outbox DROP CONSTRAINT mobile_push_outbox_console_id_check;
ALTER TABLE public.mobile_push_outbox ADD CONSTRAINT mobile_push_outbox_console_id_check CHECK(console_id IN (0,1,2));
CREATE OR REPLACE FUNCTION public.mobile_push_enqueue() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_kind text; v_console smallint;
BEGIN
 IF TG_TABLE_NAME='bookings' THEN
   IF NEW.source<>'online' OR NEW.status<>'reserved' THEN RETURN NEW; END IF;
   IF NEW.room_booking_id IS NOT NULL AND NEW.id<>NEW.room_booking_id THEN RETURN NEW; END IF;
   v_console:=CASE WHEN NEW.room_booking_id IS NOT NULL THEN 0 ELSE NEW.console_id END;
   v_kind:='new_booking';
 ELSE
   IF NEW.ended_at IS NULL THEN RETURN NEW; END IF;
   IF TG_OP='UPDATE' THEN
     IF OLD.ended_at IS NOT NULL THEN RETURN NEW; END IF;
   END IF;
   SELECT CASE WHEN b.room_booking_id IS NOT NULL THEN 0 ELSE NEW.console_id END INTO STRICT v_console FROM public.bookings b WHERE b.id=NEW.booking_id;
   v_kind:='session_end';
 END IF;
 INSERT INTO public.mobile_push_outbox(device_id,event_kind,event_id,console_id)
 SELECT d.id,v_kind,NEW.id,v_console FROM public.mobile_push_devices d
 ON CONFLICT(device_id,event_kind,event_id) DO NOTHING;
 RETURN NEW;
END $$;
create or replace function public.revenue_report() returns jsonb language sql set search_path=public,pg_temp as $$ with cfg as (select timezone z from public.cafe_settings where id=1), bounds as (select z,date_trunc('day',now() at time zone z) at time zone z d,date_trunc('week',now() at time zone z) at time zone z w,date_trunc('month',now() at time zone z) at time zone z m from cfg) select jsonb_build_object('today',coalesce(sum(p.amount) filter(where p.status='paid' and p.paid_at>=d),0),'week',coalesce(sum(p.amount) filter(where p.status='paid' and p.paid_at>=w),0),'month',coalesce(sum(p.amount) filter(where p.status='paid' and p.paid_at>=m),0),'one',coalesce(sum(p.amount) filter(where p.status='paid' and b.joysticks=1 and b.room_booking_id is null),0),'two',coalesce(sum(p.amount) filter(where p.status='paid' and b.joysticks=2 and b.room_booking_id is null),0),'three',coalesce(sum(p.amount) filter(where p.status='paid' and b.joysticks=3 and b.room_booking_id is null),0),'four',coalesce(sum(p.amount) filter(where p.status='paid' and b.joysticks=4 and b.room_booking_id is null),0),'room',coalesce(sum(p.amount) filter(where p.status='paid' and b.room_booking_id is not null),0),'unpaid',coalesce(sum(p.amount) filter(where p.status='unpaid'),0),'completed',count(*)) from public.payments p join public.gaming_sessions s on s.id=p.session_id join public.bookings b on b.id=s.booking_id cross join bounds $$;
-- CREATE OR REPLACE keeps existing privileges; explicitly reassert them as a precaution.
CREATE OR REPLACE FUNCTION public.financial_report(p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE z text; lo timestamptz; hi timestamptz; result jsonb;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>365 OR NOT isfinite(p_from) OR NOT isfinite(p_to) THEN RAISE EXCEPTION 'INVALID_REPORT_RANGE'; END IF;
  SELECT timezone INTO STRICT z FROM public.cafe_settings WHERE id=1;
  lo:=p_from::timestamp AT TIME ZONE z;
  hi:=(p_to+1)::timestamp AT TIME ZONE z;
  -- Return an explicit error rather than silently clipping a large report.
  WITH ss AS MATERIALIZED (
    SELECT s.id::text AS session_id,b.reference,b.customer_name,b.console_id,b.source,b.joysticks,(b.room_booking_id IS NOT NULL) AS room,b.hourly_rate,
      s.started_at,s.ended_at,round(extract(epoch FROM (s.ended_at-s.started_at))::numeric,3) AS seconds,
      s.total_due,p.amount,p.status,p.paid_at
    FROM public.gaming_sessions s JOIN public.bookings b ON b.id=s.booking_id
    LEFT JOIN public.payments p ON p.session_id=s.id
    WHERE s.ended_at>=lo AND s.ended_at<hi
    ORDER BY s.ended_at,s.id LIMIT 10001
  ), ev AS MATERIALIZED (
    SELECT e.id::text AS event_id,e.session_id::text AS session_id,b.reference,b.customer_name,b.console_id,b.source,b.joysticks,(b.room_booking_id IS NOT NULL) AS room,
      e.created_at,e.status,e.amount,e.actor::text AS actor
    FROM public.payment_events e JOIN public.gaming_sessions s ON s.id=e.session_id JOIN public.bookings b ON b.id=s.booking_id
    WHERE e.created_at>=lo AND e.created_at<hi
    ORDER BY e.created_at,e.id LIMIT 10001
  ) SELECT CASE WHEN (SELECT count(*) FROM ss)>10000 OR (SELECT count(*) FROM ev)>10000 THEN NULL ELSE jsonb_build_object(
    'timezone',z,'generated_at',statement_timestamp(),
    'sessions',coalesce((SELECT jsonb_agg(to_jsonb(ss) ORDER BY ended_at,session_id) FROM ss),'[]'::jsonb),
    'events',coalesce((SELECT jsonb_agg(to_jsonb(ev) ORDER BY created_at,event_id::bigint) FROM ev),'[]'::jsonb)) END INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'REPORT_TOO_LARGE'; END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.financial_report(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.financial_report(date,date) TO service_role;
REVOKE ALL ON FUNCTION public.check_room_pair(),public.guard_room_session(),public.guard_room_booking(),public.mirror_room_status(),public.set_booking_rate(),public.sync_timed_sessions(),public.cancel_booking(uuid),public.lookup_booking(text),public.console_snapshot(),public.reserve_booking(date,time,integer,integer,text,text,text),public.reserve_room(date,time,integer,text,text,text),public.revenue_report(),public.mobile_push_enqueue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_booking_rate(),public.sync_timed_sessions(),public.cancel_booking(uuid),public.lookup_booking(text),public.console_snapshot(),public.reserve_booking(date,time,integer,integer,text,text,text),public.reserve_room(date,time,integer,text,text,text),public.revenue_report() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
