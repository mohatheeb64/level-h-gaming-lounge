-- Level H v2.4.1 migration fix; requires v2.2 migration 007 already applied.
-- Back up and pause traffic before applying. Existing records and agreed rates are preserved.
BEGIN;
SELECT public.lock_arena();
LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE;
-- Widen effective rate to avoid LKR 0.01 rounding discrepancies on longer packages.
-- The original UPDATE OF trigger has a column dependency; drop and restore
-- it inside this same transaction while the bookings table is locked.
DROP TRIGGER bookings_set_rate ON public.bookings;
ALTER TABLE public.bookings ALTER COLUMN hourly_rate TYPE numeric(16,8);
CREATE TRIGGER bookings_set_rate
 BEFORE INSERT OR UPDATE OF joysticks, hourly_rate ON public.bookings
 FOR EACH ROW EXECUTE FUNCTION public.set_booking_rate();
ALTER TABLE public.bookings DROP CONSTRAINT room_booking_shape;
ALTER TABLE public.bookings ADD CONSTRAINT room_booking_shape CHECK (
 room_booking_id IS NULL OR (source='online' AND end_at IS NOT NULL
 AND extract(epoch FROM (end_at-start_at)) BETWEEN 3600 AND 21600
 AND mod(extract(epoch FROM (end_at-start_at)),1800)=0
 AND joysticks=4 AND ((console_id=1 AND id=room_booking_id) OR (console_id=2 AND id<>room_booking_id))));
CREATE OR REPLACE FUNCTION public.set_booking_rate() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_minutes numeric; v_price numeric;
BEGIN
  IF TG_OP='INSERT' THEN
    v_minutes := extract(epoch FROM (NEW.end_at-NEW.start_at))/60;
    IF NEW.room_booking_id IS NOT NULL THEN
      IF v_minutes IS NULL OR v_minutes NOT BETWEEN 60 AND 360 OR mod(v_minutes,30)<>0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
      NEW.hourly_rate := 1500;
      RETURN NEW;
    END IF;
    IF NEW.joysticks NOT IN (1,2,4) OR NEW.joysticks IS NULL
       OR v_minutes IS NULL OR v_minutes NOT BETWEEN 30 AND 360 OR mod(v_minutes,30)<>0 THEN
      RAISE EXCEPTION 'INVALID_PACKAGE';
    END IF;
    v_price := CASE NEW.joysticks
      WHEN 1 THEN floor(v_minutes/60)*500 + CASE WHEN mod(v_minutes,60)=30 THEN 350 ELSE 0 END
      WHEN 2 THEN floor(v_minutes/60)*700 + CASE WHEN mod(v_minutes,60)=30 THEN 450 ELSE 0 END
      WHEN 4 THEN floor(v_minutes/60)*1000 + CASE WHEN mod(v_minutes,60)=30 THEN 650 ELSE 0 END
    END;
    -- Store the effective rate for this specific package, not the advertised 60-minute rate.
    -- Use eight decimal places so full-session billing rounds to the quoted package amount.
    NEW.hourly_rate := v_price * 60 / v_minutes;
  ELSIF NEW.joysticks IS DISTINCT FROM OLD.joysticks
     OR NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
    RAISE EXCEPTION 'BOOKING_RATE_IMMUTABLE';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.check_availability(p_date date,p_time time,p_duration integer)
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s1 timestamptz; e1 timestamptz; n integer;
BEGIN
 IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 360 OR p_duration % 30 <> 0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 PERFORM public.sync_timed_sessions();
 SELECT s,e INTO s1,e1 FROM public.slot_bounds(p_date,p_time,p_duration);
 SELECT count(*) INTO n FROM public.free_consoles(s1,e1);
 RETURN n;
END $$;

create or replace function public.reserve_booking(p_date date,p_time time,p_duration integer,p_joysticks integer,p_name text,p_phone text,p_token_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$ declare s1 timestamptz;e1 timestamptz;c smallint;b public.bookings%rowtype; begin perform public.lock_arena(); perform public.sync_timed_sessions(); if p_duration is null or p_duration not between 30 and 360 or p_duration % 30 <> 0 then raise exception 'INVALID_PACKAGE'; end if; if p_joysticks is null or p_joysticks not in(1,2,4) or p_name is null or length(trim(p_name)) not between 2 and 100 or p_phone is null or p_phone !~ '^[+0-9 ()-]{7,20}$' or length(regexp_replace(p_phone,'[^0-9]','','g'))<7 or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_CUSTOMER'; end if; select * into b from public.bookings where token_hash=p_token_hash; if found then if b.room_booking_id is not null then raise exception 'INVALID_PACKAGE'; end if; return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2)); end if; select s,e into s1,e1 from public.slot_bounds(p_date,p_time,p_duration); select x into c from public.free_consoles(s1,e1) x limit 1; if c is null then raise exception 'TIME_UNAVAILABLE'; end if; insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) values(c,'online',trim(p_name),trim(p_phone),s1,e1,p_joysticks,p_token_hash) returning * into b; return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*p_duration/60,2)); exception when exclusion_violation or unique_violation then raise exception 'TIME_UNAVAILABLE'; end $$;

CREATE OR REPLACE FUNCTION public.reserve_room(p_date date,p_time time,p_duration integer,p_name text,p_phone text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_id uuid:=gen_random_uuid(); v_existing public.bookings%rowtype; v_start timestamptz; v_end timestamptz;
BEGIN
 PERFORM public.lock_arena();
 PERFORM public.sync_timed_sessions();
 IF p_duration IS NULL OR p_duration NOT BETWEEN 60 AND 360 OR p_duration % 30 <> 0 THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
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

create or replace function public.start_walkin(p_console integer,p_joysticks integer,p_name text,p_duration integer) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare s timestamptz; e timestamptz; b uuid; sid uuid; cfg public.cafe_settings%rowtype; ls timestamp; le timestamp;
begin
  perform public.lock_arena();
  perform public.sync_timed_sessions();
  if p_console is null or p_console not in(1,2) or p_joysticks is null or p_joysticks not in(1,2,4)
     or p_duration is null or p_duration not between 30 and 360 or p_duration % 30 <> 0 or length(coalesce(p_name,''))>100 then raise exception 'INVALID_WALKIN'; end if;
  s:=clock_timestamp(); e:=s+make_interval(mins=>p_duration);
  select * into strict cfg from public.cafe_settings where id=1;
  -- Walk-ins may operate when online booking is paused; otherwise enforce configured hours.
  if cfg.open_time is not null then
    ls:=s at time zone cfg.timezone; le:=e at time zone cfg.timezone;
    if ls::time<cfg.open_time or le::date<>ls::date or le::time>cfg.close_time then raise exception 'OUTSIDE_HOURS'; end if;
  end if;
  if not exists(select 1 from public.free_consoles(s,e) c where c=p_console) then raise exception 'TIME_UNAVAILABLE'; end if;
  insert into public.bookings(console_id,source,customer_name,start_at,end_at,joysticks,status)
    values(p_console,'walk_in',nullif(trim(p_name),''),s,e,p_joysticks,'active') returning id into b;
  insert into public.gaming_sessions(booking_id,console_id,started_at) values(b,p_console,s) returning id into sid;
  return sid;
exception when exclusion_violation or unique_violation then raise exception 'TIME_UNAVAILABLE';
end $$;
REVOKE ALL ON FUNCTION public.set_booking_rate(), public.check_availability(date,time,integer), public.reserve_booking(date,time,integer,integer,text,text,text), public.reserve_room(date,time,integer,text,text,text), public.start_walkin(integer,integer,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_booking_rate(), public.check_availability(date,time,integer), public.reserve_booking(date,time,integer,integer,text,text,text), public.reserve_room(date,time,integer,text,text,text), public.start_walkin(integer,integer,text,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
