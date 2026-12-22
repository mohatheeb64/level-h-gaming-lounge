-- Level H v2.9: administrator-only discounts on completed, unpaid sessions.
-- Keep price adjustments separate from cash receipt/reversal events.
BEGIN;
CREATE TABLE IF NOT EXISTS public.final_amount_adjustments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.gaming_sessions(id) ON DELETE CASCADE,
  previous_amount numeric(12,2) NOT NULL CHECK (previous_amount >= 0),
  new_amount numeric(12,2) NOT NULL CHECK (new_amount >= 0),
  actor uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS final_amount_adjustments_session_idx ON public.final_amount_adjustments(session_id,id);
ALTER TABLE public.final_amount_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.final_amount_adjustments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.final_amount_adjustments TO service_role;
REVOKE ALL ON SEQUENCE public.final_amount_adjustments_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.final_amount_adjustments_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.adjust_final_amount(p_id uuid, p_amount numeric, p_expected_amount numeric, p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE
  payment_row public.payments%ROWTYPE;
  current_due numeric;
  original_due numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_profiles WHERE id=p_actor AND role::text='admin') THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_FORBIDDEN';
  END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN 0 AND 9999999999.99 OR p_amount <> round(p_amount,2) THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_RANGE';
  END IF;
  -- Same payment-row lock used by set_payment: cannot change a paid amount concurrently.
  SELECT * INTO payment_row FROM public.payments WHERE session_id=p_id FOR UPDATE;
  IF NOT FOUND OR payment_row.status <> 'unpaid' THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_INVALID';
  END IF;
  SELECT s.total_due INTO current_due
  FROM public.gaming_sessions s JOIN public.bookings b ON b.id=s.booking_id
  WHERE s.id=p_id AND s.ended_at IS NOT NULL AND b.status='completed'
    AND (b.room_booking_id IS NULL OR b.id=b.room_booking_id)
  FOR UPDATE OF s;
  IF NOT FOUND OR current_due IS NULL OR current_due <> payment_row.amount THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_INVALID';
  END IF;
  IF p_expected_amount IS DISTINCT FROM payment_row.amount THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_STALE';
  END IF;
  -- The first audit row keeps the calculated bill as a ceiling, even after multiple edits.
  SELECT previous_amount INTO original_due FROM public.final_amount_adjustments
    WHERE session_id=p_id ORDER BY id LIMIT 1;
  original_due := coalesce(original_due,current_due);
  IF p_amount > original_due THEN RAISE EXCEPTION 'FINAL_AMOUNT_RANGE'; END IF;
  IF p_amount = current_due THEN RETURN; END IF;
  UPDATE public.gaming_sessions SET total_due=p_amount WHERE id=p_id;
  UPDATE public.payments SET amount=p_amount, updated_at=clock_timestamp() WHERE session_id=p_id;
  INSERT INTO public.final_amount_adjustments(session_id,previous_amount,new_amount,actor)
    VALUES(p_id,current_due,p_amount,p_actor);
  -- No payment_events insertion: a discount is not a cash reversal or a receipt.
END $$;
REVOKE ALL ON FUNCTION public.adjust_final_amount(uuid,numeric,numeric,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_final_amount(uuid,numeric,numeric,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
