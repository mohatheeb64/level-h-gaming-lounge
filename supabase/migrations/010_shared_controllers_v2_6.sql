-- Level H v2.6: six physical controllers shared by the two stations.
-- Requires v2.5 (009). Apply while booking traffic is paused, after a backup.
BEGIN;
SELECT public.lock_arena();
LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE;

-- Keep the existing room pair, agreed prices and payment logic unchanged.
-- The primary room row represents all six controllers; its linked hold uses zero extra.
CREATE OR REPLACE FUNCTION public.controller_units(p_id uuid,p_room uuid,p_joysticks integer)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN p_room IS NULL THEN p_joysticks WHEN p_id=p_room THEN 6 ELSE 0 END
$$;

-- Refuse migration if future/current reservations already exceed six; preserve all records.
DO $$ BEGIN
 IF EXISTS (
   SELECT 1 FROM public.bookings a JOIN public.bookings b ON a.console_id<>b.console_id
   WHERE a.status IN ('reserved','active') AND b.status IN ('reserved','active')
     AND (a.end_at IS NULL OR a.end_at>clock_timestamp())
     AND (b.end_at IS NULL OR b.end_at>clock_timestamp())
     AND tstzrange(a.start_at,a.end_at,'[)') && tstzrange(b.start_at,b.end_at,'[)')
     AND public.controller_units(a.id,a.room_booking_id,a.joysticks)
       + public.controller_units(b.id,b.room_booking_id,b.joysticks)>6
 ) THEN RAISE EXCEPTION 'EXISTING_CONTROLLER_CONFLICT: resolve overlapping reservations exceeding six controllers before applying v2.6'; END IF;
END $$;

-- Peak simultaneous use over the WHOLE requested period, not the sum of all bookings
-- that overlap it (successive bookings can reuse the same controllers).
CREATE OR REPLACE FUNCTION public.controller_peak(p_start timestamptz,p_end timestamptz,p_exclude uuid DEFAULT NULL)
RETURNS integer LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 WITH holds AS MATERIALIZED (
   SELECT b.start_at,b.end_at,public.controller_units(b.id,b.room_booking_id,b.joysticks) AS units
   FROM public.bookings b
   WHERE b.status IN ('reserved','active') AND b.id IS DISTINCT FROM p_exclude
     AND tstzrange(b.start_at,b.end_at,'[)') && tstzrange(p_start,p_end,'[)')
 ), checkpoints AS (
   SELECT p_start AS t UNION SELECT h.start_at FROM holds h WHERE h.start_at>p_start
 )
 SELECT coalesce(max((SELECT coalesce(sum(h.units),0) FROM holds h
    WHERE h.start_at<=c.t AND (h.end_at IS NULL OR h.end_at>c.t))),0)::integer FROM checkpoints c
$$;

-- Existing reservation and walk-in RPCs already acquire the same transaction lock
-- before reading availability and inserting. Final DB guard prevents stale clients
-- and simultaneous requests from overcommitting the shared inventory.
CREATE OR REPLACE FUNCTION public.guard_controller_capacity() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE units integer;
BEGIN
 IF NEW.status NOT IN ('reserved','active') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.status IN ('reserved','active') AND NEW.start_at IS NOT DISTINCT FROM OLD.start_at
     AND NEW.end_at IS NOT DISTINCT FROM OLD.end_at AND NEW.joysticks IS NOT DISTINCT FROM OLD.joysticks
     AND NEW.room_booking_id IS NOT DISTINCT FROM OLD.room_booking_id THEN RETURN NEW; END IF;
 END IF;
 PERFORM public.lock_arena();
 units:=public.controller_units(NEW.id,NEW.room_booking_id,NEW.joysticks);
 IF units+public.controller_peak(NEW.start_at,NEW.end_at,NEW.id)>6 THEN
   RAISE EXCEPTION 'CONTROLLERS_UNAVAILABLE';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_guard_controller_capacity ON public.bookings;
CREATE TRIGGER bookings_guard_controller_capacity
 BEFORE INSERT OR UPDATE OF status,start_at,end_at,joysticks,room_booking_id ON public.bookings
 FOR EACH ROW EXECUTE FUNCTION public.guard_controller_capacity();

-- Retain the original integer check_availability RPC for older clients.
CREATE OR REPLACE FUNCTION public.check_controller_availability(p_date date,p_time time,p_duration integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s1 timestamptz; e1 timestamptz; n integer;
BEGIN
 IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 360 OR p_duration % 30<>0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 PERFORM public.lock_arena();
 PERFORM public.sync_timed_sessions();
 SELECT s,e INTO s1,e1 FROM public.slot_bounds(p_date,p_time,p_duration);
 PERFORM public.assert_cafe_open(s1,e1);
 SELECT count(*) INTO n FROM public.free_consoles(s1,e1);
 RETURN jsonb_build_object('available',n,'controllersAvailable',greatest(0,6-public.controller_peak(s1,e1)));
END $$;

-- Staff check covers the exact planned walk-in interval, including future reservations.
CREATE OR REPLACE FUNCTION public.check_walkin_controllers(p_console integer,p_duration integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s1 timestamptz; e1 timestamptz; cfg public.cafe_settings%rowtype; ls timestamp; le timestamp;
BEGIN
 IF p_console IS NULL OR p_console NOT IN (1,2) OR p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 360 OR p_duration%30<>0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 PERFORM public.lock_arena();
 PERFORM public.sync_timed_sessions();
 s1:=clock_timestamp(); e1:=s1+make_interval(mins=>p_duration);
 SELECT * INTO STRICT cfg FROM public.cafe_settings WHERE id=1;
 IF cfg.open_time IS NOT NULL THEN
   ls:=s1 AT TIME ZONE cfg.timezone; le:=e1 AT TIME ZONE cfg.timezone;
   IF ls::time<cfg.open_time OR le::date<>ls::date OR le::time>cfg.close_time THEN RAISE EXCEPTION 'OUTSIDE_HOURS'; END IF;
 END IF;
 PERFORM public.assert_cafe_open(s1,e1);
 IF NOT EXISTS (SELECT 1 FROM public.free_consoles(s1,e1) c WHERE c=p_console) THEN RAISE EXCEPTION 'TIME_UNAVAILABLE'; END IF;
 RETURN jsonb_build_object('controllersAvailable',greatest(0,6-public.controller_peak(s1,e1)));
END $$;

REVOKE ALL ON FUNCTION public.controller_units(uuid,uuid,integer), public.controller_peak(timestamptz,timestamptz,uuid), public.guard_controller_capacity(), public.check_controller_availability(date,time,integer), public.check_walkin_controllers(integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.controller_units(uuid,uuid,integer), public.controller_peak(timestamptz,timestamptz,uuid), public.guard_controller_capacity(), public.check_controller_availability(date,time,integer), public.check_walkin_controllers(integer,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
