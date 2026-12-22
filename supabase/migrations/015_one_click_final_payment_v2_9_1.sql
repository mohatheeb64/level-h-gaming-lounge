-- Level H v2.9.1: adjustment and payment are one atomic operation.
BEGIN;
CREATE OR REPLACE FUNCTION public.adjust_and_mark_paid(p_id uuid, p_amount numeric, p_expected_amount numeric, p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  -- adjust_final_amount validates admin role, completed primary session,
  -- unpaid status, stale bill and original ceiling, and locks the payment row.
  -- Only reductions of the current displayed bill (or its unchanged value).
  IF p_amount IS NULL OR p_expected_amount IS NULL OR p_amount > p_expected_amount THEN
    RAISE EXCEPTION 'FINAL_AMOUNT_RANGE';
  END IF;
  PERFORM public.adjust_final_amount(p_id,p_amount,p_expected_amount,p_actor);
  -- Same transaction and lock: writes exactly one receipt event at the new amount.
  -- Any failure rolls back the discount and its audit row as well.
  PERFORM public.set_payment(p_id,true,p_actor);
END $$;
REVOKE ALL ON FUNCTION public.adjust_and_mark_paid(uuid,numeric,numeric,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_and_mark_paid(uuid,numeric,numeric,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
