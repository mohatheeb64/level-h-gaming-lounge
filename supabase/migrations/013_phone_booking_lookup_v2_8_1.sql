-- Phone-only lookup is not authentication. Return only limited upcoming/active session information.
BEGIN;
CREATE OR REPLACE FUNCTION public.normalize_booking_phone(p_phone text)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_phone text := btrim(p_phone); v_digits text;
BEGIN
 IF v_phone !~ '^\+?[0-9 ()-]{7,24}$' THEN RETURN NULL; END IF;
 v_digits := regexp_replace(v_phone,'[^0-9]','','g');
 IF v_digits ~ '^0[0-9]{9}$' THEN v_digits := '94'||substr(v_digits,2);
 ELSIF v_digits ~ '^00[0-9]{7,15}$' THEN v_digits := substr(v_digits,3); END IF;
 IF v_digits !~ '^[0-9]{7,15}$' THEN RETURN NULL; END IF;
 RETURN v_digits;
END $$;
CREATE INDEX IF NOT EXISTS bookings_phone_lookup_idx ON public.bookings(public.normalize_booking_phone(phone), start_at)
 WHERE source='online' AND (room_booking_id IS NULL OR room_booking_id=id);
CREATE OR REPLACE FUNCTION public.lookup_bookings_by_phone(p_phone text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'room', b.room_booking_id IS NOT NULL,
   'start_at',b.start_at,'end_at',b.end_at,'status',b.status
 ) ORDER BY b.start_at,b.id),'[]'::jsonb)
 FROM (
   SELECT id,room_booking_id,start_at,end_at,status FROM public.bookings
   WHERE source='online' AND (room_booking_id IS NULL OR room_booking_id=id)
     AND public.normalize_booking_phone(phone)=public.normalize_booking_phone(p_phone)
     AND end_at>now() AND status IN ('reserved','active','cancelled')
   ORDER BY start_at,id LIMIT 20
 ) b;
$$;
REVOKE ALL ON FUNCTION public.normalize_booking_phone(text),public.lookup_bookings_by_phone(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_booking_phone(text),public.lookup_bookings_by_phone(text) TO service_role;
COMMIT;
