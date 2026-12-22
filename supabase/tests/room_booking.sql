-- Run only on an empty, DISPOSABLE v2.2 database. All changes roll back.
BEGIN;
SELECT public.lock_arena();
DO $$
DECLARE d date; v_room uuid; v_ref text; v_hash text:=repeat('a',64); v_result jsonb; v_regular uuid; v_start timestamptz; v_sid uuid; v_due numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bookings) THEN RAISE EXCEPTION 'Use empty disposable test database only'; END IF;
 UPDATE public.cafe_settings SET timezone='Asia/Colombo',open_time='08:00',close_time='23:00' WHERE id=1;
 d:=(clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date+1;
 v_result:=public.reserve_room(d,'10:00',90,'Room test','0770000000',v_hash);
 v_ref:=v_result->>'reference';
 SELECT id INTO STRICT v_room FROM public.bookings WHERE reference=v_ref;
 IF (v_result->>'estimate')::numeric<>2250 OR (SELECT count(*) FROM public.bookings WHERE room_booking_id=v_room)<>2 THEN RAISE EXCEPTION 'Wrong room price or slots'; END IF;
 IF public.check_availability(d,'10:00',60)<>0 OR public.check_availability(d,'11:30',60)<>2 THEN RAISE EXCEPTION 'Wrong overlap or adjacency'; END IF;
 IF (public.reserve_room(d,'10:00',90,'Room test','0770000000',v_hash)->>'reference')<>v_ref THEN RAISE EXCEPTION 'Retry not idempotent'; END IF;
 BEGIN
  PERFORM public.reserve_booking(d,'10:15',30,2,'Single test','0770000000',repeat('b',64));
  RAISE EXCEPTION 'Single booking overlapped room';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'TIME_UNAVAILABLE' THEN RAISE; END IF; END;
 PERFORM public.cancel_booking(v_room);
 IF public.check_availability(d,'10:00',60)<>2 OR (SELECT count(*) FROM public.bookings WHERE room_booking_id=v_room AND status='cancelled')<>2 THEN RAISE EXCEPTION 'Cancellation did not release both'; END IF;
 v_result:=public.reserve_booking(d,'10:00',60,2,'Single test','0770000000',repeat('b',64));
 SELECT id INTO STRICT v_regular FROM public.bookings WHERE reference=v_result->>'reference';
 BEGIN
  PERFORM public.reserve_room(d,'10:00',90,'Room test','0770000000',repeat('c',64));
  RAISE EXCEPTION 'Room accepted when one station was booked';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ROOM_UNAVAILABLE' THEN RAISE; END IF; END;
 PERFORM public.cancel_booking(v_regular);
 -- Elapsed fixture exercises exact automatic start/end, one session, one bill.
 v_start:=clock_timestamp()-interval '2 hours'; v_room:=gen_random_uuid();
 INSERT INTO public.bookings(id,room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) VALUES
 (v_room,v_room,1,'online','Room auto test','0770000000',v_start,v_start+interval '90 minutes',4,repeat('d',64));
 INSERT INTO public.bookings(room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) VALUES
 (v_room,2,'online','Room auto test','0770000000',v_start,v_start+interval '90 minutes',4,repeat('e',64));
 PERFORM public.sync_timed_sessions();
 IF (SELECT count(*) FROM public.bookings WHERE room_booking_id=v_room AND status='completed')<>2 THEN RAISE EXCEPTION 'Room completion not mirrored'; END IF;
 SELECT s.id,s.total_due INTO STRICT v_sid,v_due FROM public.gaming_sessions s JOIN public.bookings b ON b.id=s.booking_id WHERE b.room_booking_id=v_room;
 IF v_due<>2250 OR (SELECT amount FROM public.payments WHERE session_id=v_sid)<>2250 THEN RAISE EXCEPTION 'Wrong completed room bill'; END IF;
 -- Active fixture tests both occupied and early release with one prorated bill.
 v_start:=clock_timestamp()-interval '30 minutes'; v_room:=gen_random_uuid();
 INSERT INTO public.bookings(id,room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) VALUES
 (v_room,v_room,1,'online','Room early test','0770000000',v_start,v_start+interval '90 minutes',4,repeat('f',64));
 INSERT INTO public.bookings(room_booking_id,console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) VALUES
 (v_room,2,'online','Room early test','0770000000',v_start,v_start+interval '90 minutes',4,repeat('1',64));
 PERFORM public.sync_timed_sessions();
 IF (SELECT count(*) FROM public.bookings WHERE room_booking_id=v_room AND status='active')<>2 THEN RAISE EXCEPTION 'Both stations not active'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(public.console_snapshot()) x WHERE x->>'status'='occupied')<>2 THEN RAISE EXCEPTION 'Public snapshot not occupied'; END IF;
 SELECT id INTO STRICT v_sid FROM public.gaming_sessions WHERE booking_id=v_room;
 v_due:=public.end_session(v_sid);
 IF v_due<750 OR v_due>751 OR public.end_session(v_sid)<>v_due THEN RAISE EXCEPTION 'Early-end bill or retry incorrect'; END IF;
 IF (SELECT count(*) FROM public.bookings WHERE room_booking_id=v_room AND status='completed')<>2 THEN RAISE EXCEPTION 'Early release not mirrored'; END IF;
 IF (SELECT count(*) FROM public.payments p JOIN public.gaming_sessions s ON s.id=p.session_id JOIN public.bookings b ON b.id=s.booking_id WHERE b.room_booking_id=v_room)<>1 THEN RAISE EXCEPTION 'Duplicate bill'; END IF;
 RAISE NOTICE 'PASS: room price, overlap, retry, cancellation, auto start/end, early end, single payment';
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
