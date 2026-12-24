-- Migration 120: cash sold between a count and the next opening was counted twice (in the opening amount and as a sale),
-- so the drawer showed a shortage that was not there. Changes no saved session.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_session_compute') IS DISTINCT FROM '149cc0a05b9803b072223f61871073cf'
     OR (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_session_open') IS DISTINCT FROM 'a9599643ef40ffd75540e3e197eb717c'
     OR (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_session_state') IS DISTINCT FROM 'b1d4c50784d682380edb0ff1cfd80011'
     OR (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'cash_session_close') IS DISTINCT FROM 'b17b8153d3d6d4e68f10b51870441795' THEN
    RAISE EXCEPTION '120: a function on this database is not the version this was written for, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.cash_session_compute(p_session_id uuid, p_counted numeric, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s       public.cash_sessions%ROWTYPE;
  v_sales jsonb;
  v_before numeric;
  v_out   numeric;
  v_in    numeric;
  v_exp   numeric;
BEGIN
  SELECT * INTO s FROM public.cash_sessions WHERE id = p_session_id;
  v_sales := public.cash_sales_between(s.shop_id, s.window_start, p_at);
  -- 120: cash sold between the last count and this opening is already in the opening amount
  v_before := (public.cash_sales_between(s.shop_id, s.window_start, s.opened_at)->>'cash')::numeric;
  SELECT COALESCE(sum(amount_lak) FILTER (WHERE kind = 'paid_out'), 0),
         COALESCE(sum(amount_lak) FILTER (WHERE kind = 'paid_in'), 0)
    INTO v_out, v_in
  FROM public.cash_movements WHERE session_id = s.id AND voided_at IS NULL;
  v_exp := s.opening_cash_lak - v_before + (v_sales->>'cash')::numeric - v_out + v_in;
  RETURN jsonb_build_object('sales', v_sales, 'cash_sales', (v_sales->>'cash')::numeric,
    'cash_before_open', v_before, 'paid_out', v_out, 'paid_in', v_in, 'expected', v_exp, 'difference', p_counted - v_exp);
END
$function$;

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
    v_carried := v_last.counted_cash_lak + (public.cash_sales_between(p_shop_id, v_last.counted_at, v_now)->>'cash')::numeric;
    IF p_opening_cash <> v_carried AND v_reason IS NULL THEN
      RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023',
        DETAIL = v_carried::text, HINT = 'the opening cash differs from the last count and the cash sold since';
    END IF;
  END IF;
  INSERT INTO public.cash_sessions (shop_id, opened_by, carried_over_lak, opening_cash_lak, opening_reason, opened_at, window_start)
  VALUES (p_shop_id, (v_who->>'id')::uuid, v_carried, p_opening_cash, v_reason, v_now,
          COALESCE(v_last.counted_at, v_now))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'session_id', v_id, 'opened_by', v_who->>'name');
END
$function$;

CREATE OR REPLACE FUNCTION public.cash_session_state(p_shop_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s      public.cash_sessions%ROWTYPE;
  v_last public.cash_sessions%ROWTYPE;
  v_sales jsonb;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  SELECT * INTO s FROM public.cash_sessions WHERE shop_id = p_shop_id AND status <> 'closed';
  IF NOT FOUND THEN
    SELECT * INTO v_last FROM public.cash_sessions
    WHERE shop_id = p_shop_id AND status = 'closed' ORDER BY closed_at DESC LIMIT 1;
    RETURN jsonb_build_object('session', NULL,
      -- 120: what should be in the drawer now: the last count and the cash sold since
      'carried_over', v_last.counted_cash_lak + (public.cash_sales_between(p_shop_id, v_last.counted_at, clock_timestamp())->>'cash')::numeric,
      'cash_since_count', (public.cash_sales_between(p_shop_id, v_last.counted_at, clock_timestamp())->>'cash')::numeric,
      'carried_from', CASE WHEN v_last.id IS NULL THEN NULL ELSE jsonb_build_object(
        'counted_at', v_last.counted_at,
        'counted_by', (SELECT name FROM public.employees WHERE id = v_last.counted_by)) END);
  END IF;
  v_sales := public.cash_sales_between(p_shop_id, s.window_start, COALESCE(s.counted_at, now()));
  RETURN jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'status', s.status, 'opened_at', s.opened_at,
      'opened_by', (SELECT name FROM public.employees WHERE id = s.opened_by),
      'opening_cash', s.opening_cash_lak, 'carried_over', s.carried_over_lak,
      'opening_reason', s.opening_reason,
      'counted_at', s.counted_at,
      'counted_by', (SELECT name FROM public.employees WHERE id = s.counted_by)),
    'movements', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'amount', m.amount_lak,
               'category', m.category, 'note', m.note, 'at', m.created_at,
               'by', (SELECT name FROM public.employees WHERE id = m.employee_id))
             ORDER BY m.created_at)
      FROM public.cash_movements m WHERE m.session_id = s.id AND m.voided_at IS NULL), '[]'::jsonb),
    -- before the count: bill counts for every type, amounts only for non-cash
    'sales', CASE WHEN s.status = 'open'
      THEN jsonb_build_object('bills', v_sales->'bills', 'void_bills', v_sales->'void_bills',
             'refund_bills', v_sales->'refund_bills',
             'test_bills', v_sales->'test_bills', 'test_total', v_sales->'test_total',
             'by_method', (SELECT COALESCE(jsonb_object_agg(k, CASE WHEN k = 'cash' THEN jsonb_build_object('bills', v->'bills') ELSE v END), '{}'::jsonb)
                           FROM jsonb_each(v_sales->'by_method') AS e(k, v)))
      ELSE v_sales END,
    'result', CASE WHEN s.status = 'open' THEN NULL ELSE jsonb_build_object(
      'counted', s.counted_cash_lak, 'expected', s.expected_cash_lak, 'difference', s.difference_lak,
      'cash_before_open', (public.cash_sales_between(p_shop_id, s.window_start, s.opened_at)->>'cash')::numeric,  -- 120
      'cash_sales', s.cash_sales_lak, 'paid_out', s.paid_out_lak, 'paid_in', s.paid_in_lak,
      'recounts', s.recounts) END);
END
$function$;

CREATE OR REPLACE FUNCTION public.cash_session_close(p_shop_id uuid, p_pin text, p_diff_reason text, p_manager_pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s         public.cash_sessions%ROWTYPE;
  v_reason  text := NULLIF(btrim(COALESCE(p_diff_reason, '')), '');
  v_alone   boolean := NULLIF(btrim(COALESCE(p_manager_pin, '')), '') IS NULL;
  v_who     jsonb;
  v_mgr     jsonb;
  v_checker uuid;
  v_counter text;
  v_now     timestamptz := now();
  v_sales   jsonb;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  SELECT * INTO s FROM public.cash_sessions WHERE shop_id = p_shop_id AND status = 'counted' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_COUNTED' USING ERRCODE = '55000', HINT = 'count the cash first';
  END IF;
  IF s.difference_lak <> 0 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023', DETAIL = s.difference_lak::text;
  END IF;

  v_who := public.cash_check_pin(p_shop_id, p_pin, false);
  IF v_who ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_who; END IF;
  IF NOT v_alone THEN
    v_mgr := public.cash_check_pin(p_shop_id, p_manager_pin, true);
    IF v_mgr ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_mgr; END IF;
    v_checker := (v_mgr->>'id')::uuid;
    IF v_checker = s.counted_by OR v_checker = (v_who->>'id')::uuid THEN
      RETURN jsonb_build_object('ok', false, 'error', 'same_person');
    END IF;
  END IF;

  UPDATE public.cash_sessions SET
    status = 'closed', closed_at = v_now, diff_reason = v_reason,
    closed_by = (v_who->>'id')::uuid, checked_by = v_checker, no_checker = v_alone
  WHERE id = s.id;

  SELECT name INTO v_counter FROM public.employees WHERE id = s.counted_by;
  IF s.difference_lak <> 0 OR v_alone THEN
    PERFORM public.cash_notify(format(E'<b>ปิดกะ: %s</b>\nคนนับ %s · %s · %s\nควรมี %s นับได้ %s%s',
      CASE WHEN s.difference_lak < 0 THEN 'เงินขาด ' || public.cash_fmt(-s.difference_lak) || ' ₭'
           WHEN s.difference_lak > 0 THEN 'เงินเกิน ' || public.cash_fmt(s.difference_lak) || ' ₭'
           ELSE 'ยอดตรง' END,
      v_counter, CASE WHEN v_alone THEN 'ไม่มีผู้ตรวจ' ELSE 'ผู้ตรวจ ' || (v_mgr->>'name') END,
      to_char(v_now AT TIME ZONE 'Asia/Vientiane', 'DD/MM HH24:MI'),
      public.cash_fmt(s.expected_cash_lak), public.cash_fmt(s.counted_cash_lak),
      CASE WHEN v_reason IS NULL THEN '' ELSE E'\nเหตุผล: ' || v_reason END));
  END IF;

  v_sales := public.cash_sales_between(p_shop_id, s.window_start, s.counted_at);
  RETURN jsonb_build_object('ok', true, 'session_id', s.id,
    'opened_at', s.opened_at, 'opened_by', (SELECT name FROM public.employees WHERE id = s.opened_by),
    'window_start', s.window_start, 'counted_at', s.counted_at, 'closed_at', v_now,
    'carried_over', s.carried_over_lak, 'opening_cash', s.opening_cash_lak, 'opening_reason', s.opening_reason,
    'sales', v_sales, 'cash_sales', s.cash_sales_lak,
    'cash_before_open', (public.cash_sales_between(p_shop_id, s.window_start, s.opened_at)->>'cash')::numeric,  -- 120
    'paid_out', s.paid_out_lak, 'paid_in', s.paid_in_lak,
    'movements', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount_lak, 'category', category, 'note', note) ORDER BY created_at)
                  FROM public.cash_movements WHERE session_id = s.id AND voided_at IS NULL), '[]'::jsonb),
    'expected', s.expected_cash_lak, 'counted', s.counted_cash_lak, 'difference', s.difference_lak,
    'diff_reason', v_reason, 'recounts', s.recounts,
    'counted_by', v_counter, 'closed_by', v_who->>'name', 'checked_by', v_mgr->>'name', 'no_checker', v_alone);
END
$function$;

COMMIT;
