-- 149: a Telegram line when a shift is opened with less or more than the last count. It never stops the opening.
-- The reason was already asked for, but nobody was told. Only cash_session_open changes. Undo: rollback-149.sql.
-- Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.cash_session_open(uuid, text, numeric, text)')) IS NOT DISTINCT FROM 'c0f9daf3aa3c2dad9dee963da79cf5f2') THEN
    RAISE EXCEPTION '149: cash_session_open(uuid, text, numeric, text) is not the expected version, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.cash_session_open(p_shop_id uuid, p_pin text, p_opening_cash numeric, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_last    public.cash_sessions%ROWTYPE;
  v_reason  text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_who     jsonb;
  v_id      uuid;
  v_now     timestamptz;
  v_carried numeric;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id) THEN
    RAISE EXCEPTION 'shop not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_opening_cash IS NULL OR p_opening_cash < 0 THEN
    RAISE EXCEPTION 'opening cash must be 0 or more' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cash_session:' || p_shop_id::text));
  IF EXISTS (SELECT 1 FROM public.cash_sessions WHERE shop_id = p_shop_id AND status <> 'closed') THEN
    RAISE EXCEPTION 'SESSION_ALREADY_OPEN' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_last FROM public.cash_sessions
  WHERE shop_id = p_shop_id AND status = 'closed' ORDER BY closed_at DESC LIMIT 1;
  v_who := public.cash_check_pin(p_shop_id, p_pin, false);
  IF v_who ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_who; END IF;

  -- 120: a sale being saved right now finishes first (as in cash_session_count), so every sale is clearly before or after opening
  PERFORM pg_advisory_xact_lock(hashtext('alan_checkout'));
  v_now := clock_timestamp();
  -- 120: the drawer should hold the last count and the cash sold since; anything else needs a reason
  IF v_last.id IS NOT NULL THEN
    v_carried := round(v_last.counted_cash_lak + (public.cash_sales_between(p_shop_id, v_last.counted_at, v_now)->>'cash')::numeric);  -- 122: whole kip
    IF p_opening_cash <> v_carried AND v_reason IS NULL THEN
      RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023',
        DETAIL = v_carried::text, HINT = 'the opening cash differs from the last count and the cash sold since';
    END IF;
  END IF;
  INSERT INTO public.cash_sessions (shop_id, opened_by, carried_over_lak, opening_cash_lak, opening_reason, opened_at, window_start)
  VALUES (p_shop_id, (v_who->>'id')::uuid, v_carried, p_opening_cash, v_reason, v_now,
          COALESCE(v_last.counted_at, v_now))
  RETURNING id INTO v_id;

  -- 149: the owner hears of it at once; cash_notify never stops the opening
  IF v_carried IS NOT NULL AND p_opening_cash <> v_carried THEN
    PERFORM public.cash_notify(format(E'<b>เปิดกะด้วยเงินไม่ตรงยอดล่าสุด</b>\nควรมี %s เปิดด้วย %s ₭ (%s %s ₭)\nเหตุผล: %s\n%s · %s',
      public.cash_fmt(v_carried), public.cash_fmt(p_opening_cash), CASE WHEN p_opening_cash < v_carried THEN 'ขาด' ELSE 'เกิน' END,
      public.cash_fmt(abs(p_opening_cash - v_carried)), v_reason, v_who->>'name', to_char(v_now AT TIME ZONE 'Asia/Vientiane', 'DD/MM HH24:MI')));
  END IF;

  RETURN jsonb_build_object('ok', true, 'session_id', v_id, 'opened_by', v_who->>'name');
END
$function$;

COMMIT;
