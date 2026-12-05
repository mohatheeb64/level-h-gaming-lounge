-- Level H v1.7. Requires v1.5 migration and v1.5.1 scheduler fix already applied.
-- Replaces only the early-end RPC, leaving cron, bookings and payments intact.
BEGIN;
SELECT public.lock_arena();
CREATE OR REPLACE FUNCTION public.end_session(p_id uuid) RETURNS numeric
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  v_session public.gaming_sessions%rowtype;
  v_booking public.bookings%rowtype;
  v_end timestamptz;
  v_due numeric;
BEGIN
  PERFORM public.lock_arena();
  -- Scheduled completion wins if already due; reconcile other consoles too.
  PERFORM public.sync_timed_sessions();
  SELECT * INTO v_session FROM public.gaming_sessions WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
  -- Retries and races return the original amount, without rewriting payment history.
  IF v_session.ended_at IS NOT NULL THEN RETURN v_session.total_due; END IF;
  SELECT * INTO v_booking FROM public.bookings WHERE id=v_session.booking_id FOR UPDATE;
  IF NOT FOUND OR v_booking.status<>'active' OR v_booking.end_at IS NULL THEN
    RAISE EXCEPTION 'INVALID_SESSION';
  END IF;
  -- Server clock only. Never charge past the original scheduled cutoff.
  v_end:=GREATEST(v_session.started_at, LEAST(clock_timestamp(),v_booking.end_at));
  v_due:=round(v_booking.hourly_rate*extract(epoch from (v_end-v_session.started_at))/3600,2);
  UPDATE public.gaming_sessions SET ended_at=v_end,total_due=v_due WHERE id=p_id;
  -- Keep the original reserved time for auditing; completed status releases availability.
  UPDATE public.bookings SET status='completed' WHERE id=v_booking.id;
  INSERT INTO public.payments(session_id,amount,status) VALUES(p_id,v_due,'unpaid');
  RETURN v_due;
END $$;
REVOKE ALL ON FUNCTION public.end_session(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.end_session(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
