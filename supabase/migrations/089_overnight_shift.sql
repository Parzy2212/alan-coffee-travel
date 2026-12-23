-- Migration 089: a drawer session left open overnight must be closed before the next sale; a manager may let it pass
-- for that day with a PIN, and it is recorded who did. A day starts at shops.day_start_time (04:00, Laos time).
-- Run AFTER the POS version that knows SHIFT_OVERNIGHT is live: an older one only says "try again".
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = 'public.cash_session_state(uuid)'::regprocedure) <> 'b1d4c50784d682380edb0ff1cfd80011'
     OR (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'checkout_order') <> '21f09e7a47202c776f9beb20cba122ae' THEN
    RAISE EXCEPTION '089: a function on this database is not the version this was written for, nothing changed';
  END IF;
END
$gate$;

ALTER TABLE public.shops ADD COLUMN day_start_time time NOT NULL DEFAULT '04:00'
  CONSTRAINT shops_day_start_time_check CHECK (day_start_time <= '12:00');

CREATE TABLE public.cash_overnight_skips (
  session_id   uuid        NOT NULL REFERENCES public.cash_sessions(id),
  business_day date        NOT NULL,
  approved_by  uuid        NOT NULL REFERENCES public.employees(id),
  approved_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, business_day)
);
ALTER TABLE public.cash_overnight_skips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_overnight_skips FROM PUBLIC, anon, authenticated;
-- the owner reads who let it pass, as with cash_sessions
GRANT SELECT ON public.cash_overnight_skips TO authenticated;
CREATE POLICY c_cash_overnight_skips_owner_read ON public.cash_overnight_skips FOR SELECT TO authenticated
  USING (public.real_shop_role_in(ARRAY['owner'::text]));

CREATE FUNCTION public.shop_business_day(p_shop_id uuid, p_at timestamptz) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT ((p_at AT TIME ZONE 'Asia/Vientiane') - day_start_time)::date FROM public.shops WHERE id = p_shop_id
$function$;

-- NULL when no session is open or it was opened today; otherwise since when, by whom, and who let it pass today.
CREATE FUNCTION public.cash_overnight(p_shop_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'session_id', s.id, 'opened_at', s.opened_at, 'opened_by', o.name,
    'skipped_by', m.name, 'skipped_at', k.approved_at)
  FROM public.cash_sessions s
  LEFT JOIN public.employees o ON o.id = s.opened_by
  LEFT JOIN public.cash_overnight_skips k ON k.session_id = s.id AND k.business_day = public.shop_business_day(p_shop_id, now())
  LEFT JOIN public.employees m ON m.id = k.approved_by
  WHERE s.shop_id = p_shop_id AND s.status <> 'closed'
    AND public.shop_business_day(p_shop_id, s.opened_at) < public.shop_business_day(p_shop_id, now())
$function$;

CREATE FUNCTION public.cash_overnight_skip(p_shop_id uuid, p_manager_pin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_open jsonb;
  v_mgr  jsonb;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);
  v_open := public.cash_overnight(p_shop_id);
  -- closed on another device, or already let pass: nothing to approve, and no PIN try is used up
  IF v_open IS NULL OR v_open->>'skipped_by' IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'by', v_open->>'skipped_by');
  END IF;
  v_mgr := public.cash_check_pin(p_shop_id, p_manager_pin, true);
  IF v_mgr ? 'error' THEN RETURN jsonb_build_object('ok', false) || v_mgr; END IF;

  INSERT INTO public.cash_overnight_skips (session_id, business_day, approved_by)
  VALUES ((v_open->>'session_id')::uuid, public.shop_business_day(p_shop_id, now()), (v_mgr->>'id')::uuid)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    PERFORM public.cash_notify(format(E'<b>มีการใช้ PIN ผู้จัดการ</b>\nขายต่อโดยยังไม่ปิดกะที่เปิดค้างตั้งแต่ %s\nผู้จัดการ %s · %s',
      to_char((v_open->>'opened_at')::timestamptz AT TIME ZONE 'Asia/Vientiane', 'DD/MM HH24:MI'), v_mgr->>'name',
      to_char(now() AT TIME ZONE 'Asia/Vientiane', 'DD/MM HH24:MI')));
  END IF;
  RETURN jsonb_build_object('ok', true, 'by', v_mgr->>'name');
END
$function$;

REVOKE ALL ON FUNCTION public.shop_business_day(uuid, timestamptz), public.cash_overnight(uuid), public.cash_overnight_skip(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cash_overnight_skip(uuid, text) TO authenticated, service_role;

-- unchanged except the line marked 089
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
      'carried_over', v_last.counted_cash_lak,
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
    'overnight', public.cash_overnight(p_shop_id),  -- 089: null when the session was opened today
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
      'cash_sales', s.cash_sales_lak, 'paid_out', s.paid_out_lak, 'paid_in', s.paid_in_lak,
      'recounts', s.recounts) END);
END
$function$;

-- unchanged except v_overnight and the part marked 089
CREATE OR REPLACE FUNCTION public.checkout_order(p_client_uuid uuid, p_shop_id uuid, p_employee_id uuid, p_cart jsonb, p_customer_id uuid, p_payment_method text, p_amount_received numeric, p_discount_lak numeric, p_discount_reason text, p_table_number text, p_customer_name text, p_staff_note text, p_is_test boolean, p_expected_total numeric, p_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_queue_number integer DEFAULT NULL::integer, p_split_cash numeric DEFAULT NULL::numeric, p_split_transfer numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_existing  public.orders%ROWTYPE;
  -- offline replay: the sale already happened, so record it rather than reject it
  v_replay    boolean := p_created_at IS NOT NULL;
  v_created   timestamptz := LEAST(COALESCE(p_created_at, now()), now());
  v_xfer_part numeric;
  v_employee  uuid := p_employee_id;
  v_note      text := NULLIF(btrim(COALESCE(p_staff_note, '')), '');
  v_day       date;
  v_order_id  uuid;
  v_queue     int;
  v_receipt   text;
  v_subtotal  numeric := 0;
  v_discount  numeric := COALESCE(p_discount_lak, 0);
  v_cap       numeric;
  v_total     numeric;
  v_change    numeric;
  v_received  numeric;
  v_method    text := lower(btrim(COALESCE(p_payment_method, '')));
  v_test      boolean := COALESCE(p_is_test, false);
  v_split     boolean := false;
  v_scash     numeric := COALESCE(p_split_cash, 0);
  v_sxfer     numeric := COALESCE(p_split_transfer, 0);
  item        jsonb;
  v_rid       uuid;
  v_qty       int;
  v_price     numeric;
  v_vid       uuid;
  v_vactive   boolean;
  v_sweet     text;
  v_shots     int;
  v_cust      text;
  v_shot_price numeric;
  v_lines     jsonb := '[]'::jsonb;
  v_warnings  jsonb := '[]'::jsonb;
  v_overnight jsonb;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  IF p_client_uuid IS NULL THEN
    RAISE EXCEPTION 'client_uuid is required' USING ERRCODE = '22023';
  END IF;

  -- same checkout sent again: return the first result, change nothing
  SELECT * INTO v_existing FROM public.orders WHERE client_uuid = p_client_uuid;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing.id, 'queue_number', v_existing.queue_number,
      'receipt_number', v_existing.receipt_number, 'subtotal_lak', v_existing.subtotal_lak,
      'discount_lak', v_existing.discount_amount, 'total_lak', v_existing.total_lak,
      'change_lak', v_existing.change_amount, 'status', v_existing.status, 'duplicate', true,
      'stock_warnings', '[]'::jsonb);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id) THEN
    RAISE EXCEPTION 'shop not found' USING ERRCODE = 'P0002';
  END IF;
  -- a test bill skips stock, sales and the drawer count, so it is only accepted inside a test
  -- window a manager opened with a PIN (060); an offline bill replayed later is kept as a real sale
  IF v_test AND NOT EXISTS (
    SELECT 1 FROM public.pos_test_windows w
    WHERE w.shop_id = p_shop_id AND w.started_at <= v_created AND v_created < COALESCE(w.ended_at, w.ends_at)
  ) THEN
    IF NOT v_replay THEN
      RAISE EXCEPTION 'TEST_MODE_OFF' USING ERRCODE = '42501';
    END IF;
    v_test := false;
  END IF;
  -- 089: a drawer left open since an earlier day is closed first, or a manager lets it pass for today.
  -- An offline bill is already sold and a test bill never reaches the drawer: both go through.
  IF NOT v_replay AND NOT v_test THEN
    v_overnight := public.cash_overnight(p_shop_id);
    IF v_overnight IS NOT NULL AND v_overnight->>'skipped_by' IS NULL THEN
      RAISE EXCEPTION 'SHIFT_OVERNIGHT' USING ERRCODE = '42501', DETAIL = v_overnight::text;
    END IF;
  END IF;
  IF v_employee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.employees WHERE id = v_employee AND shop_id = p_shop_id AND is_active
  ) THEN
    IF NOT v_replay THEN
      RAISE EXCEPTION 'employee is not an active member of this shop' USING ERRCODE = '42501';
    END IF;
    v_employee := NULL;
  END IF;
  IF v_method NOT IN ('cash', 'qr', 'transfer', 'card', 'split') THEN
    RAISE EXCEPTION 'unknown payment method: %', p_payment_method USING ERRCODE = '22023';
  END IF;
  IF p_cart IS NULL OR jsonb_typeof(p_cart) <> 'array' OR jsonb_array_length(p_cart) = 0 THEN
    RAISE EXCEPTION 'cart is empty' USING ERRCODE = '22023';
  END IF;
  -- an offline bill keeps its real sale time only within 24 hours and inside the open
  -- drawer session, with 5 minutes of slack for a slow tablet clock (071); an older one
  -- waits on the POS for a manager
  IF v_replay AND (v_created < now() - interval '24 hours' OR v_created < COALESCE(
       (SELECT s.opened_at - interval '5 minutes' FROM public.cash_sessions s WHERE s.shop_id = p_shop_id AND s.status <> 'closed'),
       '-infinity'::timestamptz)) THEN
    RAISE EXCEPTION 'SALE_TOO_OLD: sold %, more than 24 hours ago or before the open drawer session',
      to_char(v_created AT TIME ZONE 'Asia/Vientiane', 'YYYY-MM-DD HH24:MI') USING ERRCODE = '22023';
  END IF;

  SELECT extra_shot_price_lak INTO v_shot_price FROM public.shops WHERE id = p_shop_id;

  -- prices from the menu variants, never from the client
  FOR item IN SELECT * FROM jsonb_array_elements(p_cart) LOOP
    v_rid := NULLIF(item->>'recipe_id', '')::uuid;
    v_qty := (item->>'qty')::int;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 999 THEN
      RAISE EXCEPTION 'invalid quantity' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.recipes
    WHERE id = v_rid AND (v_replay OR (COALESCE(is_active, true) AND NOT COALESCE(is_archived, false)));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'menu item not available: %', COALESCE(item->>'recipe_id', '?') USING ERRCODE = 'P0002';
    END IF;

    v_cust := COALESCE(item->>'customization', '');
    v_vid := NULLIF(item->>'variant_id', '')::uuid;
    IF v_vid IS NOT NULL THEN
      SELECT price_lak, is_active INTO v_price, v_vactive FROM public.menu_variants
      WHERE id = v_vid AND recipe_id = v_rid;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'variant does not belong to this menu item' USING ERRCODE = '22023';
      END IF;
      IF NOT v_vactive AND NOT v_replay THEN
        RAISE EXCEPTION 'menu item not available: %', v_rid USING ERRCODE = 'P0002';
      END IF;
    ELSE
      -- a POS still running pre-072 code (or an offline bill saved by it) sends no variant:
      -- use the one price, else the hot/iced named in the note; drop once every POS runs 072 code
      SELECT v.id, v.price_lak INTO v_vid, v_price
      FROM public.menu_variants v
      WHERE v.recipe_id = v_rid AND (v.is_active OR v_replay)
      ORDER BY (v.kind = 'default' AND v.is_active) DESC,
               COALESCE(v.kind = CASE WHEN v_cust ~ '(เย็น|ເຢັນ|Iced)' THEN 'iced'
                                      WHEN v_cust ~ '(ร้อน|ຮ້ອນ|Hot)' THEN 'hot' END, false) DESC,
               v.is_active DESC, v.sort_order, v.price_lak
      LIMIT 1;
      IF v_vid IS NULL THEN
        RAISE EXCEPTION 'menu item not available: %', v_rid USING ERRCODE = 'P0002';
      END IF;
    END IF;

    v_sweet := lower(NULLIF(item->>'sweetness', ''));
    IF v_sweet IS NULL THEN
      v_sweet := CASE WHEN v_cust LIKE '%ไม่หวาน%' THEN 'none' WHEN v_cust LIKE '%หวานน้อย%' THEN 'less'
                      WHEN v_cust LIKE '%หวานมาก%' THEN 'more' ELSE 'normal' END;
    ELSIF v_sweet NOT IN ('none', 'less', 'normal', 'more') THEN
      RAISE EXCEPTION 'unknown sweetness: %', v_sweet USING ERRCODE = '22023';
    END IF;

    v_shots := COALESCE((item->>'extra_shots')::int, 0);
    IF v_shots < 0 OR v_shots > 9 THEN
      RAISE EXCEPTION 'extra shots must be 0 to 9' USING ERRCODE = '22023';
    END IF;
    IF v_shots > 0 AND v_shot_price IS NULL THEN
      IF NOT v_replay THEN
        RAISE EXCEPTION 'EXTRA_SHOT_NOT_SET' USING ERRCODE = '22023';
      END IF;
      v_shots := 0;
    END IF;
    v_price := v_price + v_shots * COALESCE(v_shot_price, 0);

    v_subtotal := v_subtotal + v_qty * v_price;
    v_lines := v_lines || jsonb_build_object('recipe_id', v_rid, 'variant_id', v_vid, 'qty', v_qty,
      'price', v_price, 'sweetness', v_sweet, 'extra_shots', v_shots, 'customization', NULLIF(v_cust, ''));
  END LOOP;

  IF v_discount < 0 OR v_discount > v_subtotal THEN
    RAISE EXCEPTION 'discount must be between 0 and the subtotal' USING ERRCODE = '22023';
  END IF;
  -- cap = 15% + the customer's VIP % (loyalty_settings, 070), then the POS rounds the amount
  -- to pay down to 500 or 1,000: allow the 1,000 rounding, the larger of the two
  IF v_discount > 0 THEN
    v_cap := round(v_subtotal * (15 + COALESCE((SELECT public.vip_discount_percent(p_shop_id, c.vip_tier)
                                                FROM public.customers c WHERE c.id = p_customer_id), 0)) / 100);
    v_cap := v_subtotal - GREATEST(floor((v_subtotal - v_cap) / 1000) * 1000, 0);
    IF v_discount > v_cap AND NOT EXISTS (SELECT 1 FROM public.pos_discount_approvals a
        WHERE a.client_uuid = p_client_uuid AND a.shop_id = p_shop_id AND a.max_discount_lak >= v_discount) THEN
      RAISE EXCEPTION 'DISCOUNT_NEEDS_PIN' USING ERRCODE = '42501', DETAIL = v_cap::text;
    END IF;
  END IF;
  v_total := v_subtotal - v_discount;

  IF v_replay AND p_expected_total IS DISTINCT FROM v_total THEN
    v_note := concat_ws(' · ', v_note, 'ออฟไลน์คิดเงิน ' || COALESCE(p_expected_total::text, '?') || ' ₭ ราคาระบบ ' || v_total || ' ₭');
  ELSIF p_expected_total IS NULL OR p_expected_total <> v_total THEN
    RAISE EXCEPTION 'PRICE_CHANGED' USING DETAIL = v_total::text,
      HINT = 'menu prices changed since the POS loaded; reload and try again';
  END IF;

  IF v_method = 'cash' THEN
    v_received := COALESCE(p_amount_received, 0);
    IF v_received < v_total AND NOT v_replay THEN
      RAISE EXCEPTION 'cash received is less than the total' USING ERRCODE = '22023';
    END IF;
    v_change := GREATEST(v_received - v_total, 0);
  ELSIF v_method = 'split' AND (p_split_cash IS NOT NULL OR p_split_transfer IS NOT NULL) THEN
    v_split := true;
    IF v_scash < 0 OR v_sxfer < 0 THEN
      RAISE EXCEPTION 'split parts must be 0 or more' USING ERRCODE = '22023';
    END IF;
    IF v_sxfer > v_total AND NOT v_replay THEN
      RAISE EXCEPTION 'the transfer part is more than the total' USING ERRCODE = '22023';
    END IF;
    IF v_scash + v_sxfer < v_total AND NOT v_replay THEN
      RAISE EXCEPTION 'the split payment is less than the total' USING ERRCODE = '22023';
    END IF;
    v_received := v_scash + v_sxfer;
    v_change := GREATEST(v_scash + v_sxfer - v_total, 0);
    v_xfer_part := LEAST(v_sxfer, v_total);
  ELSE
    v_received := NULLIF(p_amount_received, 0);
    v_change := NULL;
  END IF;

  -- queue + receipt numbers are counted across all shops (as before): one checkout at a time
  v_day := (v_created AT TIME ZONE 'Asia/Vientiane')::date;
  PERFORM pg_advisory_xact_lock(hashtext('alan_checkout'));
  -- an online sale is stamped after the lock, so a drawer count (which takes
  -- the same lock) never misses a sale that was still being saved
  IF NOT v_replay THEN
    v_created := clock_timestamp();
    v_day := (v_created AT TIME ZONE 'Asia/Vientiane')::date;
  END IF;

  -- the lock holder may find this checkout already saved by a concurrent call
  SELECT * INTO v_existing FROM public.orders WHERE client_uuid = p_client_uuid;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing.id, 'queue_number', v_existing.queue_number,
      'receipt_number', v_existing.receipt_number, 'subtotal_lak', v_existing.subtotal_lak,
      'discount_lak', v_existing.discount_amount, 'total_lak', v_existing.total_lak,
      'change_lak', v_existing.change_amount, 'status', v_existing.status, 'duplicate', true,
      'stock_warnings', '[]'::jsonb);
  END IF;

  IF p_queue_number IS NOT NULL AND p_queue_number > 0 AND NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE queue_number = p_queue_number AND (created_at AT TIME ZONE 'Asia/Vientiane')::date = v_day
  ) THEN
    v_queue := p_queue_number;
  ELSE
    SELECT COALESCE(MAX(queue_number), 0) + 1 INTO v_queue
    FROM public.orders
    WHERE (created_at AT TIME ZONE 'Asia/Vientiane')::date = v_day
      AND queue_number < 900;
  END IF;

  SELECT to_char(v_day, 'YYYYMMDD') || '-' || lpad((count(*) + 1)::text, 4, '0') INTO v_receipt
  FROM public.orders WHERE receipt_number LIKE to_char(v_day, 'YYYYMMDD') || '-%';

  INSERT INTO public.orders (
    client_uuid, shop_id, staff_id, employee_id, customer_id,
    payment_method, payment_currency, amount_received, change_amount,
    discount_lak, discount_amount, discount_reason,
    subtotal_lak, total_lak, table_number, customer_name, staff_note,
    queue_number, queue_status, receipt_number, is_test, status, created_at
  ) VALUES (
    p_client_uuid, p_shop_id, 'ff000000-0000-0000-0000-000000000001', v_employee, p_customer_id,
    v_method, 'LAK', v_received, v_change,
    v_discount, v_discount, NULLIF(btrim(COALESCE(p_discount_reason, '')), ''),
    v_subtotal, v_total, NULLIF(btrim(COALESCE(p_table_number, '')), ''),
    NULLIF(btrim(COALESCE(p_customer_name, '')), ''), v_note,
    v_queue, 'waiting', v_receipt, v_test, CASE WHEN v_test THEN 'test' ELSE 'paid' END, v_created
  )
  RETURNING id INTO v_order_id;

  -- what the bill was paid with (net of change)
  IF v_split THEN
    IF LEAST(v_scash, v_total - v_xfer_part) > 0 THEN
      INSERT INTO public.order_payments (order_id, method, amount_lak, created_at)
      VALUES (v_order_id, 'cash', LEAST(v_scash, v_total - v_xfer_part), v_created);
    END IF;
    IF v_xfer_part > 0 THEN
      INSERT INTO public.order_payments (order_id, method, amount_lak, created_at)
      VALUES (v_order_id, 'transfer', v_xfer_part, v_created);
    END IF;
  ELSE
    INSERT INTO public.order_payments (order_id, method, amount_lak, created_at)
    VALUES (v_order_id, v_method, CASE WHEN v_method = 'cash' AND v_received < v_total THEN v_received ELSE v_total END, v_created);
  END IF;

  -- unit_cost_lak = ingredient cost at the time of sale, so later price changes leave old profit alone
  INSERT INTO public.order_items (order_id, recipe_id, variant_id, qty, unit_price_lak, customization,
                                  sweetness, extra_shots, unit_cost_lak)
  SELECT v_order_id, (l->>'recipe_id')::uuid, (l->>'variant_id')::uuid, (l->>'qty')::int, (l->>'price')::numeric,
         l->>'customization', l->>'sweetness', (l->>'extra_shots')::int,
         public.variant_unit_cost((l->>'variant_id')::uuid, l->>'sweetness', (l->>'extra_shots')::int)
  FROM jsonb_array_elements(v_lines) l;

  IF NOT v_test THEN
    -- low stock never stops a sale (owner decision 2026-11-13): it is reported back instead
    SELECT COALESCE(jsonb_agg(jsonb_build_object('inventory_id', i.id, 'name', COALESCE(i.name_th, i.name),
             'unit', i.unit, 'needed', u.qty, 'had', i.current_qty) ORDER BY i.name), '[]'::jsonb)
    INTO v_warnings
    FROM public.order_stock_usage(v_order_id) u
    JOIN public.inventory i ON i.id = u.inventory_id
    WHERE u.qty > 0 AND i.current_qty < u.qty AND COALESCE(i.is_active, true);

    PERFORM public.stock_cut_for_order(v_order_id);

    IF p_customer_id IS NOT NULL THEN
      UPDATE public.customers
      SET lifetime_spend_lak = COALESCE(lifetime_spend_lak, 0) + v_total,
          visit_count        = COALESCE(visit_count, 0) + 1,
          last_visit         = now(),
          updated_at         = now()
      WHERE id = p_customer_id;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (staff_id, action, table_name, row_id, after_data)
  VALUES ('ff000000-0000-0000-0000-000000000001', 'create_order', 'orders', v_order_id,
    jsonb_build_object('order_id', v_order_id, 'queue_number', v_queue, 'total_lak', v_total,
      'payment_method', v_method, 'employee_id', v_employee, 'is_test', v_test,
      'offline', v_replay, 'stock_warnings', v_warnings));

  RETURN jsonb_build_object(
    'order_id', v_order_id, 'queue_number', v_queue, 'receipt_number', v_receipt,
    'subtotal_lak', v_subtotal, 'discount_lak', v_discount, 'total_lak', v_total,
    'change_lak', v_change, 'status', CASE WHEN v_test THEN 'test' ELSE 'paid' END, 'duplicate', false,
    'stock_warnings', v_warnings);
END;
$function$;
COMMIT;
