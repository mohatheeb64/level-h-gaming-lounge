-- Additive, read-only reporting; run after v1.8. No existing records are modified.
BEGIN;
CREATE INDEX IF NOT EXISTS payment_events_created_report_idx ON public.payment_events(created_at,id);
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
    SELECT s.id::text AS session_id,b.reference,b.customer_name,b.console_id,b.source,b.joysticks,b.hourly_rate,
      s.started_at,s.ended_at,round(extract(epoch FROM (s.ended_at-s.started_at))::numeric,3) AS seconds,
      s.total_due,p.amount,p.status,p.paid_at
    FROM public.gaming_sessions s JOIN public.bookings b ON b.id=s.booking_id
    LEFT JOIN public.payments p ON p.session_id=s.id
    WHERE s.ended_at>=lo AND s.ended_at<hi
    ORDER BY s.ended_at,s.id LIMIT 10001
  ), ev AS MATERIALIZED (
    SELECT e.id::text AS event_id,e.session_id::text AS session_id,b.reference,b.customer_name,b.console_id,b.source,b.joysticks,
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
NOTIFY pgrst,'reload schema';
COMMIT;
