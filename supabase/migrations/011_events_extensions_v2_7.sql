-- v2.7: extensions, public tournaments and online promotional codes. Requires v2.6.
-- Apply in a maintenance window after a backup. No deletion or historical repricing.
BEGIN;
SELECT public.lock_arena();
LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE;
CREATE TABLE public.promotional_offers (
 code text PRIMARY KEY CHECK(code ~ '^[A-Z0-9_-]{3,24}$'),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=500),
 percent integer NOT NULL CHECK(percent BETWEEN 1 AND 90),
 start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at>start_at),
 enabled boolean NOT NULL DEFAULT true
);
ALTER TABLE public.bookings ADD COLUMN promo_code text, ADD COLUMN promo_percent integer NOT NULL DEFAULT 0;
ALTER TABLE public.bookings ADD CONSTRAINT booking_promo_snapshot CHECK ((promo_code IS NULL AND promo_percent=0) OR (promo_code IS NOT NULL AND promo_percent BETWEEN 1 AND 90));
CREATE TABLE public.tournaments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
 game text NOT NULL CHECK(length(trim(game)) BETWEEN 1 AND 100),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=1000),
 start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at>start_at),
 capacity integer NOT NULL CHECK(capacity BETWEEN 2 AND 128),
 entry_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK(entry_fee>=0),
 cancelled boolean NOT NULL DEFAULT false
);
CREATE TABLE public.tournament_registrations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid NOT NULL REFERENCES public.tournaments(id),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 100),
 phone text NOT NULL CHECK(phone ~ '^[0-9]{7,15}$'),
 created_at timestamptz NOT NULL DEFAULT now(), cancelled boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX tournament_registration_unique ON public.tournament_registrations(tournament_id,phone) WHERE NOT cancelled;
ALTER TABLE public.promotional_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promotional_offers,public.tournaments,public.tournament_registrations FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.promotional_offers,public.tournaments,public.tournament_registrations TO service_role;
CREATE TRIGGER tournament_revision AFTER INSERT OR UPDATE OR DELETE ON public.tournaments FOR EACH STATEMENT EXECUTE FUNCTION public.bump_revision();
CREATE TRIGGER promo_revision AFTER INSERT OR UPDATE OR DELETE ON public.promotional_offers FOR EACH STATEMENT EXECUTE FUNCTION public.bump_revision();
-- Preserve all existing rates on insert/update; allow only the two new rate transitions.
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
  ELSE
    IF NEW.joysticks IS DISTINCT FROM OLD.joysticks THEN RAISE EXCEPTION 'BOOKING_RATE_IMMUTABLE'; END IF;
    -- Only the service-role RPCs below may update these fields; anon/authenticated cannot write bookings.
    IF NEW.promo_code IS DISTINCT FROM OLD.promo_code OR NEW.promo_percent IS DISTINCT FROM OLD.promo_percent THEN
      IF OLD.promo_code IS NOT NULL OR NEW.promo_code IS NULL OR OLD.status<>'reserved' OR NEW.status<>OLD.status
        OR NEW.end_at IS DISTINCT FROM OLD.end_at OR NEW.start_at IS DISTINCT FROM OLD.start_at
        OR NEW.promo_percent NOT BETWEEN 1 AND 90
        OR NEW.hourly_rate<>round(OLD.hourly_rate*(100-NEW.promo_percent)/100,8)
      THEN RAISE EXCEPTION 'BOOKING_RATE_IMMUTABLE'; END IF;
    ELSIF NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
      IF OLD.status<>'active' OR NEW.status<>OLD.status OR NEW.start_at IS DISTINCT FROM OLD.start_at
        OR NEW.end_at IS DISTINCT FROM OLD.end_at+interval '30 minutes' THEN RAISE EXCEPTION 'BOOKING_RATE_IMMUTABLE'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER bookings_set_rate ON public.bookings;
CREATE TRIGGER bookings_set_rate BEFORE INSERT OR UPDATE OF joysticks,hourly_rate,promo_code,promo_percent ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.set_booking_rate();
CREATE OR REPLACE FUNCTION public.guard_room_booking() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.room_booking_id IS DISTINCT FROM OLD.room_booking_id OR (OLD.room_booking_id IS NOT NULL AND
 (NEW.id IS DISTINCT FROM OLD.id OR NEW.console_id IS DISTINCT FROM OLD.console_id OR NEW.source IS DISTINCT FROM OLD.source
 OR NEW.start_at IS DISTINCT FROM OLD.start_at OR (NEW.end_at IS DISTINCT FROM OLD.end_at AND NOT (OLD.status='active' AND NEW.status='active' AND NEW.end_at=OLD.end_at+interval '30 minutes')))) THEN
  RAISE EXCEPTION 'ROOM_BOOKING_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.check_room_pair() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE v_group uuid; v_primary public.bookings%rowtype; v_secondary public.bookings%rowtype;
BEGIN
 IF TG_OP='DELETE' THEN v_group:=OLD.room_booking_id; ELSE v_group:=NEW.room_booking_id; END IF;
 IF v_group IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE room_booking_id=v_group) THEN RETURN NULL; END IF;
 SELECT * INTO v_primary FROM public.bookings WHERE room_booking_id=v_group AND id=v_group AND console_id=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'ROOM_PRIMARY_MISSING'; END IF;
 SELECT * INTO v_secondary FROM public.bookings WHERE room_booking_id=v_group AND id<>v_group AND console_id=2;
 IF NOT FOUND OR v_primary.start_at IS DISTINCT FROM v_secondary.start_at OR v_primary.end_at IS DISTINCT FROM v_secondary.end_at
 OR v_primary.status IS DISTINCT FROM v_secondary.status OR v_primary.hourly_rate IS DISTINCT FROM v_secondary.hourly_rate OR v_primary.promo_code IS DISTINCT FROM v_secondary.promo_code OR v_primary.promo_percent IS DISTINCT FROM v_secondary.promo_percent THEN
   RAISE EXCEPTION 'ROOM_HOLD_MISMATCH';
 END IF;
 RETURN NULL;
END $$;

-- A quote must cover the entire reserved interval. No stacking; historical snapshot never depends on current offer.
CREATE FUNCTION public.promo_percent_for_slot(p_code text,p_start timestamptz,p_end timestamptz)
RETURNS integer LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 IF coalesce(trim(p_code),'')='' THEN RETURN 0; END IF;
 SELECT percent INTO n FROM public.promotional_offers WHERE code=upper(trim(p_code)) AND enabled AND start_at<=p_start AND end_at>=p_end;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PROMO'; END IF;
 RETURN n;
END $$;
CREATE FUNCTION public.quote_promo(p_code text,p_date date,p_time time,p_duration integer)
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE a timestamptz;b timestamptz;
BEGIN
 SELECT s,e INTO a,b FROM public.slot_bounds(p_date,p_time,p_duration);
 RETURN public.promo_percent_for_slot(p_code,a,b);
END $$;
CREATE FUNCTION public.reserve_with_promo(p_date date,p_time time,p_duration integer,p_joysticks integer,p_name text,p_phone text,p_token_hash text,p_room boolean,p_code text,p_expected integer)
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
 n:=public.promo_percent_for_slot(p_code,a,e1);
 IF n=0 OR n IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'INVALID_PROMO'; END IF;
 IF p_room THEN PERFORM public.reserve_room(p_date,p_time,p_duration,p_name,p_phone,p_token_hash);
 ELSE PERFORM public.reserve_booking(p_date,p_time,p_duration,p_joysticks,p_name,p_phone,p_token_hash); END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE token_hash=p_token_hash;
 UPDATE public.bookings SET promo_code=upper(trim(p_code)),promo_percent=n,hourly_rate=round(hourly_rate*(100-n)/100,8)
 WHERE id=b.id OR room_booking_id=b.id;
 RETURN public.lookup_booking(p_token_hash);
END $$;
-- Extend exactly once per displayed cutoff. The base quote is preserved; each added 30 min
-- uses the listed half-hour tariff (no promo on added time). Early end uses the updated blended rate.
CREATE FUNCTION public.extend_session(p_id uuid,p_expected_end timestamptz)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s public.gaming_sessions%rowtype;b public.bookings%rowtype;cfg public.cafe_settings%rowtype;
 e1 timestamptz; lstart timestamp; lend timestamp; extra numeric; total numeric; rate numeric;
BEGIN
 PERFORM public.lock_arena(); PERFORM public.sync_timed_sessions();
 SELECT * INTO s FROM public.gaming_sessions WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR s.ended_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE id=s.booking_id FOR UPDATE;
 IF b.status<>'active' OR b.end_at IS NULL OR b.end_at<=clock_timestamp() THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
 IF b.end_at IS DISTINCT FROM p_expected_end THEN RAISE EXCEPTION 'STALE_EXTENSION'; END IF;
 e1:=b.end_at+interval '30 minutes';
 IF e1>b.start_at+interval '6 hours' THEN RAISE EXCEPTION 'EXTENSION_LIMIT'; END IF;
 SELECT * INTO STRICT cfg FROM public.cafe_settings WHERE id=1;
 lstart:=b.start_at AT TIME ZONE cfg.timezone; lend:=e1 AT TIME ZONE cfg.timezone;
 IF cfg.open_time IS NOT NULL AND (lend::date<>lstart::date OR lend::time>cfg.close_time OR lstart::time<cfg.open_time) THEN RAISE EXCEPTION 'OUTSIDE_HOURS'; END IF;
 PERFORM public.assert_cafe_open(b.start_at,e1);
 extra:=CASE WHEN b.room_booking_id IS NOT NULL THEN 750 WHEN b.joysticks=1 THEN 350 WHEN b.joysticks=2 THEN 450 WHEN b.joysticks=4 THEN 650 ELSE NULL END;
 IF extra IS NULL THEN RAISE EXCEPTION 'INVALID_PACKAGE'; END IF;
 total:=round(b.hourly_rate*extract(epoch FROM(b.end_at-b.start_at))/3600,2)+extra;
 rate:=round(total*3600/extract(epoch FROM(e1-b.start_at)),8);
 -- Exclusion constraint + existing controller and closure triggers recheck both station holds.
 UPDATE public.bookings SET end_at=e1,hourly_rate=rate WHERE id=b.id OR room_booking_id=b.id;
 RETURN jsonb_build_object('end_at',e1,'total',total,'extra',extra);
 EXCEPTION WHEN exclusion_violation THEN RAISE EXCEPTION 'TIME_UNAVAILABLE';
END $$;
-- Tournament slots block regular bookings and walk-ins using the same arena lock.
CREATE OR REPLACE FUNCTION public.assert_cafe_open(p_start timestamptz,p_end timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.cafe_closure c WHERE tstzrange(c.start_at,c.end_at,'[)') && tstzrange(p_start,p_end,'[)')) THEN RAISE EXCEPTION 'CAFE_CLOSED'; END IF;
 IF EXISTS (SELECT 1 FROM public.tournaments t WHERE NOT t.cancelled AND tstzrange(t.start_at,t.end_at,'[)') && tstzrange(p_start,p_end,'[)')) THEN RAISE EXCEPTION 'TOURNAMENT_UNAVAILABLE'; END IF;
END $$;
CREATE FUNCTION public.create_tournament(p_title text,p_game text,p_description text,p_start timestamp,p_end timestamp,p_capacity integer,p_fee numeric)
RETURNS uuid LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE cfg public.cafe_settings%rowtype;a timestamptz;b timestamptz;v_id uuid;
BEGIN
 PERFORM public.lock_arena(); PERFORM public.sync_timed_sessions();
 SELECT * INTO STRICT cfg FROM public.cafe_settings WHERE id=1;
 a:=p_start AT TIME ZONE cfg.timezone;b:=p_end AT TIME ZONE cfg.timezone;
 IF a IS NULL OR b IS NULL OR a<=clock_timestamp() OR b<=a OR (a AT TIME ZONE cfg.timezone)<>p_start OR (b AT TIME ZONE cfg.timezone)<>p_end THEN RAISE EXCEPTION 'INVALID_EVENT_TIME'; END IF;
 IF cfg.open_time IS NOT NULL AND (p_start::date<>p_end::date OR p_start::time<cfg.open_time OR p_end::time>cfg.close_time) THEN RAISE EXCEPTION 'OUTSIDE_HOURS'; END IF;
 PERFORM public.assert_cafe_open(a,b);
 IF (SELECT count(*) FROM public.free_consoles(a,b))<>2 THEN RAISE EXCEPTION 'TIME_UNAVAILABLE'; END IF;
 INSERT INTO public.tournaments(title,game,description,start_at,end_at,capacity,entry_fee) VALUES(trim(p_title),trim(p_game),trim(coalesce(p_description,'')),a,b,p_capacity,p_fee) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
CREATE FUNCTION public.cancel_tournament(p_id uuid) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.lock_arena(); UPDATE public.tournaments SET cancelled=true WHERE id=p_id AND end_at>clock_timestamp() AND NOT cancelled;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_EVENT'; END IF;
END $$;
CREATE FUNCTION public.register_tournament(p_id uuid,p_name text,p_phone text) RETURNS uuid LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE t public.tournaments%rowtype; v_id uuid; v_phone text;
BEGIN
 PERFORM public.lock_arena(); SELECT * INTO t FROM public.tournaments WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.cancelled OR t.start_at<=clock_timestamp() THEN RAISE EXCEPTION 'REGISTRATION_CLOSED'; END IF;
 v_phone:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 IF v_phone ~ '^0[0-9]{9}$' THEN v_phone:='94'||substr(v_phone,2); END IF;
 IF v_phone !~ '^[0-9]{7,15}$' OR p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_CUSTOMER'; END IF;
 IF EXISTS(SELECT 1 FROM public.tournament_registrations WHERE tournament_id=p_id AND phone=v_phone AND NOT cancelled) THEN RAISE EXCEPTION 'ALREADY_REGISTERED'; END IF;
 IF (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=p_id AND NOT cancelled)>=t.capacity THEN RAISE EXCEPTION 'TOURNAMENT_FULL'; END IF;
 INSERT INTO public.tournament_registrations(tournament_id,name,phone) VALUES(p_id,trim(p_name),v_phone) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
CREATE FUNCTION public.cancel_tournament_registration(p_id uuid) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.lock_arena(); UPDATE public.tournament_registrations SET cancelled=true WHERE id=p_id AND NOT cancelled;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_EVENT'; END IF;
END $$;
-- A closure cannot silently overlap a tournament; cancel the tournament first.
CREATE FUNCTION public.guard_closure_tournament() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.lock_arena();
 IF EXISTS(SELECT 1 FROM public.tournaments t WHERE NOT cancelled AND t.end_at>clock_timestamp() AND tstzrange(t.start_at,t.end_at,'[)') && tstzrange(NEW.start_at,NEW.end_at,'[)')) THEN RAISE EXCEPTION 'TOURNAMENT_UNAVAILABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER closure_tournament_guard BEFORE INSERT OR UPDATE ON public.cafe_closure FOR EACH ROW EXECUTE FUNCTION public.guard_closure_tournament();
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
 IF EXISTS (SELECT 1 FROM public.tournaments t WHERE NOT t.cancelled AND t.end_at>clock_timestamp() AND tstzrange(t.start_at,t.end_at,'[)') && tstzrange(v_start,v_end,'[)')) THEN RAISE EXCEPTION 'TOURNAMENT_UNAVAILABLE'; END IF;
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
-- Display a reserved station during a live tournament (no fake gaming session or payment).
CREATE OR REPLACE FUNCTION public.console_snapshot() RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.sync_timed_sessions();
 RETURN (SELECT jsonb_agg(jsonb_build_object('id',c.id,'status',CASE WHEN EXISTS(SELECT 1 FROM public.bookings b WHERE b.console_id=c.id AND b.status='active') THEN 'occupied' WHEN EXISTS(SELECT 1 FROM public.tournaments t WHERE NOT cancelled AND start_at<=now() AND end_at>now()) OR EXISTS(SELECT 1 FROM public.bookings b WHERE b.console_id=c.id AND b.status='reserved' AND b.start_at<=now() AND b.end_at>now()) THEN 'reserved' ELSE 'available' END) ORDER BY c.id) FROM public.consoles c);
END $$;
REVOKE ALL ON FUNCTION public.promo_percent_for_slot(text,timestamptz,timestamptz),public.quote_promo(text,date,time,integer),public.reserve_with_promo(date,time,integer,integer,text,text,text,boolean,text,integer),public.extend_session(uuid,timestamptz),public.create_tournament(text,text,text,timestamp,timestamp,integer,numeric),public.cancel_tournament(uuid),public.register_tournament(uuid,text,text),public.cancel_tournament_registration(uuid),public.guard_closure_tournament() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.promo_percent_for_slot(text,timestamptz,timestamptz),public.quote_promo(text,date,time,integer),public.reserve_with_promo(date,time,integer,integer,text,text,text,boolean,text,integer),public.extend_session(uuid,timestamptz),public.create_tournament(text,text,text,timestamp,timestamp,integer,numeric),public.cancel_tournament(uuid),public.register_tournament(uuid,text,text),public.cancel_tournament_registration(uuid),public.guard_closure_tournament() TO service_role;
-- Serialize offer edits with booking acceptance so a price cannot change mid-reservation.
CREATE FUNCTION public.save_promotional_offer(p_code text,p_title text,p_description text,p_percent integer,p_start timestamp,p_end timestamp)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE z text;a timestamptz;b timestamptz;
BEGIN
 PERFORM public.lock_arena(); SELECT timezone INTO STRICT z FROM public.cafe_settings WHERE id=1;
 a:=p_start AT TIME ZONE z;b:=p_end AT TIME ZONE z;
 IF a IS NULL OR b IS NULL OR b<=a OR b<=clock_timestamp() OR (a AT TIME ZONE z)<>p_start OR (b AT TIME ZONE z)<>p_end THEN RAISE EXCEPTION 'INVALID_OFFER'; END IF;
 INSERT INTO public.promotional_offers(code,title,description,percent,start_at,end_at,enabled) VALUES(upper(trim(p_code)),trim(p_title),coalesce(p_description,''),p_percent,a,b,true)
 ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,percent=EXCLUDED.percent,start_at=EXCLUDED.start_at,end_at=EXCLUDED.end_at,enabled=true;
END $$;
CREATE FUNCTION public.disable_promotional_offer(p_code text) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.lock_arena(); UPDATE public.promotional_offers SET enabled=false WHERE code=upper(trim(p_code));
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_OFFER'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.save_promotional_offer(text,text,text,integer,timestamp,timestamp),public.disable_promotional_offer(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_promotional_offer(text,text,text,integer,timestamp,timestamp),public.disable_promotional_offer(text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
