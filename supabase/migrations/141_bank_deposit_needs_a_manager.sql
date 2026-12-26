-- 141: a bank deposit (or money the owner keeps) needs the PIN of a manager. Before, any staff PIN was enough.
-- Only the PIN check of cash_movement_add and the blanks cut off its category change: cash_deposit_add (139) goes through it, so both ways are covered. The
-- entry is saved under the manager's name. A PIN of nobody counts with the other manager PIN questions (5, then a wait).
-- Works with the POS before and after this change: the older one also sends whatever PIN was typed, and says "wrong PIN"
-- for a staff PIN, however often it is tried. Undo: rollback-141.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.cash_movement_add(uuid, text, text, numeric, text, text, uuid)')) IS DISTINCT FROM 'e0efb889fe7e7dc4d81eed1aac4ad34e' THEN
    RAISE EXCEPTION '141: cash_movement_add on this database is not the version this was written for, nothing changed';
  END IF;
  IF to_regprocedure('public.cash_deposit_add(uuid, text, numeric, text, uuid)') IS NULL THEN
    RAISE EXCEPTION '141: cash_deposit_add of migration 139 is missing, nothing changed';
  END IF;
END
$gate$;

-- the live definition, with the parts marked 141. CREATE OR REPLACE keeps who may call it
CREATE OR REPLACE FUNCTION public.cash_movement_add(p_shop_id uuid, p_pin text, p_kind text, p_amount numeric, p_category text, p_note text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_session uuid;
  -- 141: every kind of blank, so that the deposit category with a tab or line break behind it is still the deposit category
  v_cat     text := NULLIF(regexp_replace(COALESCE(p_category, ''), E'^[\\s\u00a0\u200b\ufeff]+|[\\s\u00a0\u200b\ufeff]+$', '', 'g'), '');
  v_who     jsonb;
  v_id      uuid;
  v_prev    public.cash_movements%ROWTYPE;
  v_deposit constant text := 'ฝากธนาคาร / เจ้าของเก็บ';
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

  -- 141: money for the bank or the owner leaves with the PIN of a manager, also when it is not sent through cash_deposit_add.
  -- The right PIN of somebody else is refused without counting as a guess: a till page from before 141 still asks for the
  -- PIN of the person paying, and five of those would lock the manager out. A PIN of nobody still counts
  IF v_cat = v_deposit THEN
    IF GREATEST(public.pin_attempt_wait(public.pin_guess_scope(p_shop_id)), public.pin_attempt_wait('void:' || p_shop_id::text)) = 0
       AND (SELECT bool_and(e.role <> 'manager') FROM public.employees e
            WHERE e.shop_id = p_shop_id AND e.is_active AND COALESCE(p_pin, '') ~ '^[0-9]{4}$' AND e.pin_hash = extensions.crypt(p_pin, e.pin_hash)) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin', 'need', 'manager');
    END IF;
  END IF;
  v_who := public.cash_check_pin(p_shop_id, p_pin, v_cat = v_deposit);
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

COMMIT;
