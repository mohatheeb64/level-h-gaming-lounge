-- OPTIONAL: run only on a disposable Supabase test database with v1.9 and migration 006 installed.
-- Rolls back all fixture records. Does not use or change real customer records.
BEGIN;
SELECT public.lock_arena();
DO $$
DECLARE
 z text; lo timestamptz; hi timestamptz;
 b_old uuid; b_new uuid; s_old uuid; s_new uuid; r jsonb;
BEGIN
 SELECT timezone INTO STRICT z FROM public.cafe_settings WHERE id=1;
 lo:='2000-02-01'::date::timestamp AT TIME ZONE z;
 hi:='2000-03-01'::date::timestamp AT TIME ZONE z;
 INSERT INTO public.bookings(console_id,source,customer_name,start_at,end_at,joysticks,status)
 VALUES(1,'walk_in','Report test prior month',lo-interval '2 hours',lo-interval '1 hour',2,'completed') RETURNING id INTO b_old;
 INSERT INTO public.bookings(console_id,source,customer_name,start_at,end_at,joysticks,status)
 VALUES(2,'walk_in','Report test this month',lo,lo+interval '1 hour',4,'completed') RETURNING id INTO b_new;
 INSERT INTO public.gaming_sessions(booking_id,console_id,started_at,ended_at,total_due)
 VALUES(b_old,1,lo-interval '2 hours',lo-interval '1 hour',700) RETURNING id INTO s_old;
 INSERT INTO public.gaming_sessions(booking_id,console_id,started_at,ended_at,total_due)
 VALUES(b_new,2,lo,lo+interval '1 hour',1000) RETURNING id INTO s_new;
 INSERT INTO public.payments(session_id,amount,status,paid_at) VALUES(s_old,700,'paid',lo),(s_new,1000,'unpaid',NULL);
 INSERT INTO public.payment_events(session_id,status,amount,created_at) VALUES
 (s_old,'paid',700,lo),(s_new,'paid',1000,lo+interval '2 hours'),(s_new,'unpaid',1000,hi-interval '1 second'),(s_new,'paid',1000,hi);
 r:=public.financial_report('2000-02-01','2000-02-29');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'sessions') x WHERE x->>'session_id'=s_new::text AND x->>'status'='unpaid') THEN RAISE EXCEPTION 'Missing completed session'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(r->'sessions') x WHERE x->>'session_id'=s_old::text) THEN RAISE EXCEPTION 'Prior-month session incorrectly included'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(r->'events') x WHERE x->>'session_id' IN(s_new::text,s_old::text))<>3 THEN RAISE EXCEPTION 'Payment event range error'; END IF;
 IF (SELECT sum(CASE WHEN x->>'status'='paid' THEN (x->>'amount')::numeric ELSE -(x->>'amount')::numeric END) FROM jsonb_array_elements(r->'events') x WHERE x->>'session_id' IN(s_new::text,s_old::text))<>700 THEN RAISE EXCEPTION 'Net amount mismatch'; END IF;
 IF has_function_privilege('anon','public.financial_report(date,date)','EXECUTE') OR has_function_privilege('authenticated','public.financial_report(date,date)','EXECUTE') THEN RAISE EXCEPTION 'Report RPC not private'; END IF;
 RAISE NOTICE 'Report fixture assertions passed.';
END $$;
ROLLBACK;
