-- Migration 123: money taken from or put in the drawer is saved once, also when the answer got lost and the cashier taps again.
-- The POS sends one request id per entry; a repeat answers with what was saved the first time. Without an id nothing changes,
-- so the POS that is live now keeps working. Run BEFORE the POS version that sends the id. Does not depend on 122.
-- Undo: rollback-123.sql. Not safe to run twice: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_movement_add') <> 1
     OR (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_movement_add') IS DISTINCT FROM '06e111b9441f743cb65f2c175d2751b4' THEN
    RAISE EXCEPTION '123: cash_movement_add on this database is not the version this was written for, nothing changed';
  END IF;
END
$gate$;

ALTER TABLE public.cash_movements ADD COLUMN request_id uuid UNIQUE;

-- as before, plus p_request_id
DROP FUNCTION public.cash_movement_add(uuid, text, text, numeric, text, text);
CREATE FUNCTION public.cash_movement_add(p_shop_id uuid, p_pin text, p_kind text, p_amount numeric, p_category text, p_note text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_session uuid;
  v_cat     text := NULLIF(btrim(COALESCE(p_category, '')), '');
  v_who     jsonb;
  v_id      uuid;
  v_prev    public.cash_movements%ROWTYPE;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  IF p_kind NOT IN ('paid_out', 'paid_in') THEN
    RAISE EXCEPTION 'unknown kind: %', p_kind USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be more than 0' USING ERRCODE = '22023';
  END IF;
  IF v_cat IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_session FROM public.cash_sessions WHERE shop_id = p_shop_id AND status = 'open' FOR UPDATE;
  -- the session row is locked first, so a repeat sent while the first is still running waits and then sees it.
  -- Looked up before the open-session check: the shift may have been counted since
  SELECT * INTO v_prev FROM public.cash_movements WHERE request_id = p_request_id AND shop_id = p_shop_id;
  IF v_session IS NULL AND v_prev.id IS NULL THEN
    RAISE EXCEPTION 'NO_OPEN_SESSION' USING ERRCODE = '55000';
  END IF;

  v_who := public.cash_check_pin(p_shop_id, p_pin, false);
  IF v_who ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_who; END IF;

  IF v_prev.id IS NOT NULL THEN
    -- what was saved the first time: the person may have typed something else since
    RETURN jsonb_build_object('ok', true, 'id', v_prev.id, 'duplicate', true,
      'saved', jsonb_build_object('kind', v_prev.kind, 'amount', v_prev.amount_lak, 'category', v_prev.category, 'note', v_prev.note));
  END IF;

  INSERT INTO public.cash_movements (session_id, shop_id, kind, amount_lak, category, note, employee_id, request_id)
  VALUES (v_session, p_shop_id, p_kind, p_amount, v_cat, NULLIF(btrim(COALESCE(p_note, '')), ''), (v_who->>'id')::uuid, p_request_id)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'by', v_who->>'name');
END
$function$;
REVOKE ALL ON FUNCTION public.cash_movement_add(uuid, text, text, numeric, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cash_movement_add(uuid, text, text, numeric, text, text, uuid) TO authenticated, service_role;

COMMIT;
