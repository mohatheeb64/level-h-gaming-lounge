-- Level H: December package prices. Existing v1.9+ database only.
-- Pause booking traffic and staff walk-ins until the matching application is deployed.
-- Existing bookings, even future ones, keep their original agreed rates.
BEGIN;
SELECT public.lock_arena();
LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE;
CREATE OR REPLACE FUNCTION public.set_booking_rate() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_minutes numeric; v_price numeric;
BEGIN
  IF TG_OP='INSERT' THEN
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
REVOKE ALL ON FUNCTION public.set_booking_rate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_booking_rate() TO service_role;
-- Prevent accidental migration onto a schema that does not have the pricing trigger.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.bookings'::regclass AND tgname='bookings_set_rate' AND NOT tgisinternal AND tgenabled IN ('O','A') AND tgfoid='public.set_booking_rate()'::regprocedure) THEN
   RAISE EXCEPTION 'REQUIRED_PRICING_TRIGGER_MISSING';
 END IF;
END $$;
-- Availability also rejects durations outside the advertised packages.
CREATE OR REPLACE FUNCTION public.check_availability(p_date date,p_time time,p_duration integer)
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s1 timestamptz; e1 timestamptz; n integer;
BEGIN
 IF p_duration IS NULL OR p_duration NOT IN (30,60) THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 PERFORM public.sync_timed_sessions();
 SELECT s,e INTO s1,e1 FROM public.slot_bounds(p_date,p_time,p_duration);
 SELECT count(*) INTO n FROM public.free_consoles(s1,e1);
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.check_availability(date,time,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_availability(date,time,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
