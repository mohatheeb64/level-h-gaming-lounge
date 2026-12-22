-- Run only on a disposable empty database with migrations through 009. Rolls back.
BEGIN;
SELECT public.lock_arena();
DO $$
DECLARE d date; r jsonb; bid uuid;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bookings) OR EXISTS(SELECT 1 FROM public.cafe_closure) THEN RAISE EXCEPTION 'Use an empty disposable database'; END IF;
 UPDATE public.cafe_settings SET timezone='Asia/Colombo',open_time='08:00',close_time='23:00' WHERE id=1;
 d:=(clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date+1;
 r:=public.reserve_room(d,'10:00',90,'Closure test','0770000000',repeat('a',64));
 SELECT id INTO STRICT bid FROM public.bookings WHERE reference=r->>'reference';
 r:=public.manage_cafe_closure('preview',d+time '11:00',d+time '13:00','Maintenance');
 IF (r->>'count')::int<>1 OR (r->>'saved')::boolean THEN RAISE EXCEPTION 'Preview should count room once'; END IF;
 r:=public.manage_cafe_closure('save',d+time '11:00',d+time '13:00','Maintenance');
 IF (r->>'saved')::boolean OR EXISTS(SELECT 1 FROM public.cafe_closure) THEN RAISE EXCEPTION 'Saved despite conflict'; END IF;
 PERFORM public.cancel_booking(bid);
 r:=public.manage_cafe_closure('save',d+time '11:00',d+time '13:00','Maintenance');
 IF NOT (r->>'saved')::boolean THEN RAISE EXCEPTION 'Closure not saved'; END IF;
 IF public.check_availability(d,'10:00',60)<>2 OR public.check_availability(d,'13:00',60)<>2 THEN RAISE EXCEPTION 'Adjacent slots should be available'; END IF;
 BEGIN PERFORM public.check_availability(d,'10:30',60); RAISE EXCEPTION 'Availability should reject overlap'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CAFE_CLOSED' THEN RAISE; END IF; END;
 BEGIN PERFORM public.reserve_booking(d,'11:00',60,2,'Closure test','0770000000',repeat('b',64)); RAISE EXCEPTION 'Single accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CAFE_CLOSED' THEN RAISE; END IF; END;
 BEGIN PERFORM public.reserve_room(d,'12:00',90,'Closure test','0770000000',repeat('c',64)); RAISE EXCEPTION 'Room accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CAFE_CLOSED' THEN RAISE; END IF; END;
 PERFORM public.manage_cafe_closure('reopen',NULL,NULL,'');
 IF public.check_availability(d,'11:00',60)<>2 THEN RAISE EXCEPTION 'Reopen failed'; END IF;
 PERFORM public.manage_cafe_closure('save',NULL,NULL,'Emergency closure');
 BEGIN PERFORM public.start_walkin(1,1,'Test',60); RAISE EXCEPTION 'Walk-in accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN ('CAFE_CLOSED','OUTSIDE_HOURS') THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS: preview, conflict rejection, closure, boundaries, online bookings, reopen and walk-in rejection';
END $$;
ROLLBACK;
