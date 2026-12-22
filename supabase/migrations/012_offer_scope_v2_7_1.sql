-- v2.7.1: targeted promotional offers. Requires completed v2.7 migration.
-- Pause bookings and offer edits during migration/deployment. Existing offers default to both.
BEGIN;
SELECT public.lock_arena();
ALTER TABLE public.promotional_offers ADD COLUMN booking_scope text NOT NULL DEFAULT 'both'
 CHECK (booking_scope IN ('single','room','both'));

CREATE FUNCTION public.promo_percent_for_slot(p_code text,p_start timestamptz,p_end timestamptz,p_room boolean)
RETURNS integer LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE n integer; scope text;
BEGIN
 IF coalesce(trim(p_code),'')='' THEN RETURN 0; END IF;
 SELECT percent,booking_scope INTO n,scope FROM public.promotional_offers WHERE code=upper(trim(p_code)) AND enabled AND start_at<=p_start AND end_at>=p_end;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PROMO'; END IF;
 IF p_room IS NULL OR (scope<>'both' AND scope<>CASE WHEN p_room THEN 'room' ELSE 'single' END) THEN RAISE EXCEPTION 'INVALID_PROMO_SCOPE'; END IF;
 RETURN n;
END $$;

CREATE FUNCTION public.quote_promo(p_code text,p_date date,p_time time,p_duration integer,p_room boolean)
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE a timestamptz;b timestamptz;
BEGIN
 SELECT s,e INTO a,b FROM public.slot_bounds(p_date,p_time,p_duration);
 RETURN public.promo_percent_for_slot(p_code,a,b,p_room);
END $$;

CREATE OR REPLACE FUNCTION public.reserve_with_promo(p_date date,p_time time,p_duration integer,p_joysticks integer,p_name text,p_phone text,p_token_hash text,p_room boolean,p_code text,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE b public.bookings%rowtype; n integer; a timestamptz; e1 timestamptz;
BEGIN
 PERFORM public.lock_arena();
 SELECT * INTO b FROM public.bookings WHERE token_hash=p_token_hash;
 IF FOUND THEN
   IF (b.room_booking_id IS NOT NULL) IS DISTINCT FROM p_room OR (b.room_booking_id IS NOT NULL AND b.id<>b.room_booking_id) THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
   RETURN public.lookup_booking(p_token_hash);
 END IF;
 SELECT s,e INTO a,e1 FROM public.slot_bounds(p_date,p_time,p_duration);
 n:=public.promo_percent_for_slot(p_code,a,e1,p_room);
 IF n=0 OR n IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'INVALID_PROMO'; END IF;
 IF p_room THEN PERFORM public.reserve_room(p_date,p_time,p_duration,p_name,p_phone,p_token_hash);
 ELSE PERFORM public.reserve_booking(p_date,p_time,p_duration,p_joysticks,p_name,p_phone,p_token_hash); END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE token_hash=p_token_hash;
 UPDATE public.bookings SET promo_code=upper(trim(p_code)),promo_percent=n,hourly_rate=round(hourly_rate*(100-n)/100,8)
 WHERE id=b.id OR room_booking_id=b.id;
 RETURN public.lookup_booking(p_token_hash);
END $$;

CREATE FUNCTION public.save_promotional_offer(p_code text,p_title text,p_description text,p_percent integer,p_start timestamp,p_end timestamp,p_scope text)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE z text;a timestamptz;b timestamptz;
BEGIN
 PERFORM public.lock_arena(); SELECT timezone INTO STRICT z FROM public.cafe_settings WHERE id=1;
 IF p_scope IS NULL OR p_scope NOT IN ('single','room','both') THEN RAISE EXCEPTION 'INVALID_OFFER'; END IF;
 a:=p_start AT TIME ZONE z;b:=p_end AT TIME ZONE z;
 IF a IS NULL OR b IS NULL OR b<=a OR b<=clock_timestamp() OR (a AT TIME ZONE z)<>p_start OR (b AT TIME ZONE z)<>p_end THEN RAISE EXCEPTION 'INVALID_OFFER'; END IF;
 INSERT INTO public.promotional_offers(code,title,description,percent,start_at,end_at,enabled,booking_scope) VALUES(upper(trim(p_code)),trim(p_title),coalesce(p_description,''),p_percent,a,b,true,p_scope)
 ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,percent=EXCLUDED.percent,start_at=EXCLUDED.start_at,end_at=EXCLUDED.end_at,enabled=true,booking_scope=EXCLUDED.booking_scope;
END $$;

-- Remove old signatures so older clients cannot quote or overwrite a restricted offer as unrestricted.
DROP FUNCTION public.quote_promo(text,date,time,integer);
DROP FUNCTION public.promo_percent_for_slot(text,timestamptz,timestamptz);
DROP FUNCTION public.save_promotional_offer(text,text,text,integer,timestamp,timestamp);
REVOKE ALL ON FUNCTION public.promo_percent_for_slot(text,timestamptz,timestamptz,boolean),public.quote_promo(text,date,time,integer,boolean),public.save_promotional_offer(text,text,text,integer,timestamp,timestamp,text),public.reserve_with_promo(date,time,integer,integer,text,text,text,boolean,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.promo_percent_for_slot(text,timestamptz,timestamptz,boolean),public.quote_promo(text,date,time,integer,boolean),public.save_promotional_offer(text,text,text,integer,timestamp,timestamp,text),public.reserve_with_promo(date,time,integer,integer,text,text,text,boolean,text,integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
