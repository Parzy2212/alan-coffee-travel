-- 148: counting the drawer a second time takes the cash sold since the first count into account.
-- Before, that cash showed as "over", hid a shortage, and the next opening added it a second time. Only cash_session_recount changes.
-- Undo: rollback-148.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.cash_session_recount(uuid, text, numeric)')) IS NOT DISTINCT FROM '2ba56ceb98a8ebbc371a8221f3945f97') THEN
    RAISE EXCEPTION '148: cash_session_recount(uuid, text, numeric) is not the expected version, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.cash_session_recount(p_shop_id uuid, p_manager_pin text, p_counted numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s     public.cash_sessions%ROWTYPE;
  v_mgr jsonb;
  c     jsonb;
  v_now timestamptz;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  IF p_counted IS NULL OR p_counted < 0 THEN
    RAISE EXCEPTION 'counted cash must be 0 or more' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.cash_sessions WHERE shop_id = p_shop_id AND status = 'counted' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_COUNTED' USING ERRCODE = '55000';
  END IF;

  v_mgr := public.cash_check_pin(p_shop_id, p_manager_pin, true);
  IF v_mgr ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_mgr; END IF;

  -- 135: a bill that is arriving late is either in this count or noted after it, never lost between them
  PERFORM pg_advisory_xact_lock(hashtext('alan_checkout'));
  -- 148: a recount is a new count of the whole drawer, so cash sold since the first count belongs to it
  v_now := clock_timestamp();
  c := public.cash_session_compute(s.id, p_counted, v_now);
  UPDATE public.cash_sessions SET
    counted_cash_lak = p_counted, cash_sales_lak = (c->>'cash_sales')::numeric,
    paid_out_lak = (c->>'paid_out')::numeric, paid_in_lak = (c->>'paid_in')::numeric,
    expected_cash_lak = (c->>'expected')::numeric, difference_lak = (c->>'difference')::numeric,
    recounts = recounts + 1, counted_at = v_now
  WHERE id = s.id;
  PERFORM public.cash_notify(format(E'<b>มีการใช้ PIN ผู้จัดการ</b>\nนับเงินซ้ำ: เดิม %s ใหม่ %s ₭ (ควรมี %s)\nผู้จัดการ %s · %s',
    public.cash_fmt(s.counted_cash_lak), public.cash_fmt(p_counted), public.cash_fmt((c->>'expected')::numeric),
    v_mgr->>'name', to_char(now() AT TIME ZONE 'Asia/Vientiane', 'DD/MM HH24:MI')));
  RETURN jsonb_build_object('ok', true, 'session_id', s.id, 'counted', p_counted, 'checked_by', v_mgr->>'name') || c;
END
$function$;

COMMIT;
