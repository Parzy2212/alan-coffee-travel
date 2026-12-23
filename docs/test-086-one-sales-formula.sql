-- ============================================================
--  Test for migration 086 (one sales formula for every report)
--  CHANGES NOTHING: one DO block that always ends in an error ("086 TEST RESULTS ..."), so everything
--  rolls back: test sign-ins, bills, menu items, staff. Telegram is replaced by a stub in the block.
--  Every line should start with PASS. Run as postgres, copy the error text back.
--  Built from docs/test-086.template.sql by scripts/build-migration-test.sh; shows no real sales data.
--  One set of bills with sums worked out by hand (2020-01-10, a day without real bills), read through
--  every report, the cash drawer and cash_flow; then moved to today for the "today / N days" reports.
-- ============================================================
DO $test$
DECLARE
  c_real constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_d    constant date := '2020-01-10';
  c_t0   constant timestamptz := '2020-01-10 00:00+07';
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  c_own uuid := gen_random_uuid(); c_mgr uuid := gen_random_uuid(); c_cash uuid := gen_random_uuid();
  c_view uuid := gen_random_uuid(); c_other uuid := gen_random_uuid();
  v_shop2 uuid; v_emp uuid; v_staff uuid; v_ph uuid;
  r1 uuid; r2 uuid; r3 uuid;
  b uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 13));
  v_body text; report text := ''; s jsonb; s0 jsonb; d jsonb; j jsonb; v_r text; v_bad text; v_n numeric; v_m numeric;
  v_rows0 text; v_sig0 text; v_fn text; v_role record;
  c_member constant text[] := ARRAY['SELECT public.sales_summary(current_date,current_date)::text', 'SELECT public.get_dashboard_stats()::text',
    'SELECT count(*) FROM public.get_hourly_sales(NULL)', 'SELECT count(*) FROM public.get_menu_performance(7)', 'SELECT count(*) FROM public.get_menu_with_stats()',
    'SELECT count(*) FROM public.get_recipe_sales_history(gen_random_uuid(),7)', 'SELECT count(*) FROM public.get_customization_stats(7)'];
  c_owner constant text[] := ARRAY['SELECT public.get_current_cash_balance()::text', 'SELECT count(*) FROM public.get_cash_flow_summary(current_date,current_date)',
    'SELECT count(*) FROM public.get_daily_cashflow(2020,1)', 'SELECT count(*) FROM public.get_cash_flow_entries()', 'SELECT count(*) FROM public.get_budget_summary()'];
  c_inner constant text[] := ARRAY['SELECT count(*) FROM public.sales_bills(gen_random_uuid(),current_date,current_date)',
    'SELECT count(*) FROM public.sales_lines(gen_random_uuid(),current_date,current_date)'];
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_st text; v_msg text;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true);
    BEGIN
      EXECUTE 'SET LOCAL ROLE ' || CASE WHEN p_user IS NULL THEN 'anon' ELSE 'authenticated' END;
      EXECUTE p_sql INTO v_res;
      v_res := 'ok:' || COALESCE(v_res, 'null');
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      v_res := 'E' || v_st || ':' || v_msg;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_res;
  END $f$;
  -- a json value read as p_user; an error stops the test
  CREATE FUNCTION pg_temp.t_json(p_user uuid, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $f$
  DECLARE v text := pg_temp.t_run(p_user, p_sql);
  BEGIN
    IF v NOT LIKE 'ok:%' THEN RAISE EXCEPTION '086 TEST: % => %', p_sql, v; END IF;
    RETURN NULLIF(substr(v, 4), 'null')::jsonb;
  END $f$;

  LOCK TABLE public.orders IN SHARE ROW EXCLUSIVE MODE;
  CREATE OR REPLACE FUNCTION public.notify_telegram(p_message text, p_type text DEFAULT 'general')
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN END $f$;

  SELECT count(*) || md5(string_agg(o::text, ';' ORDER BY id)) INTO v_rows0 FROM public.orders o;
  SELECT string_agg(p.oid::regprocedure::text || pg_get_function_result(p.oid), ';' ORDER BY p.oid::regprocedure::text) INTO v_sig0
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'get\_%';

  v_body := $body$
-- ============================================================
--  086 — one sales formula for every report; profit after discounts; no silent zeros
--
--  Wrong on production after 085 (read-only check 2026-12-23):
--    * get_dashboard_stats / get_menu_performance: profit ignores the bill discount, and the cost is
--      today's recipe with the hot and iced lines added together, not order_items.unit_cost_lak (the
--      cost stored at the sale). get_menu_with_stats: 30-day sales before discount.
--    * get_recipe_sales_history: the join repeats the all-time total (test and void bills included) on
--      every day.
--    * get_staff_analytics / get_staff_performance: group by orders.staff_id, which checkout_order always
--      fills with a placeholder; the person who sold is orders.employee_id.
--    * A deleted menu item (order_items.recipe_id set to NULL) vanishes from the menu report.
--    * The 5 finance functions run with the caller's rights: anyone but the owner gets 0, not an error.
--  After 086:
--    * A sale = a bill with status 'paid', not a test bill, of the shop (NULL shop_id = the real shop),
--      on its Vientiane day, worth total_lak (after discount). Written once, in sales_bills().
--    * sales_lines(): the bill total spread over its lines by price, rounded cumulatively, so lines add
--      up to the bill exactly. No cost stored, or 0 = "no cost data", never "free".
--    * sales_summary(from, to): totals, per day and per menu item, from one read.
--    * The older report functions keep name, arguments, columns and who may call them, and read from the
--      two functions above. They never return NULL: the client on the site before the push calls
--      margin_pct.toFixed(). Without cost data they give profit 0 / margin 0; sales_summary gives NULL.
--    * The 5 finance functions raise 42501 for anyone but the owner (the tables were owner-only already).
--  Not touched: selling, voiding, the cash drawer, cash_flow, policies, any data row.
--  Safe to run more than once.
-- ============================================================

-- 0) only replace the bodies that were checked on production (or this migration's own)
DO $chk$
DECLARE
  v_fn  text;
  v_md5 text;
  v_src text;
BEGIN
  FOR v_fn, v_md5 IN VALUES
    ('public.get_dashboard_stats()', '94caa3fde67a477eaaf7886dec1ebbde'),
    ('public.get_hourly_sales(date)', 'bbf7f17a1964ae0c3c145a98e039a49b'),
    ('public.get_menu_performance(integer)', 'ff1a8d9e6caf592f2564202566758c25'),
    ('public.get_menu_with_stats()', '2d9140f7a2218e45181b4062a1a7642f'),
    ('public.get_recipe_sales_history(uuid,integer)', 'bfc8097ca2c3d60cdb62d04ee89722df'),
    ('public.get_customization_stats(integer)', 'bdf9f9446035c126b1987c0db5ff6fdb'),
    ('public.get_staff_analytics()', '4f71514d3ece01a35a5a5da13d6b9db6'),
    ('public.get_staff_performance(uuid,integer)', 'f7044af8df05645afea666cf9a4f244b'),
    ('public.get_current_cash_balance()', '7ca0b6e5a01e8268668aa4793ae601cc'),
    ('public.get_cash_flow_summary(date,date)', '7b71ef45bc02eb81f48f6736829e99e4'),
    ('public.get_daily_cashflow(integer,integer)', '46390a87d715c88704ebc06c44a6d7c8'),
    ('public.get_cash_flow_entries(date,date,text,integer,integer)', '00f51ec551d6b87d25059b85fbd12ce2'),
    ('public.get_budget_summary()', 'c685b3d83839ffd76f8462666bb006da')
  LOOP
    SELECT replace(prosrc, E'\r', '') INTO v_src FROM pg_proc WHERE oid = to_regprocedure(v_fn);
    IF v_src IS NULL OR (md5(v_src) <> v_md5 AND strpos(v_src, '-- 086') = 0) THEN
      RAISE EXCEPTION '086: % is not the expected one (md5 %)', v_fn, COALESCE(md5(v_src), 'missing');
    END IF;
  END LOOP;
END
$chk$;

CREATE INDEX IF NOT EXISTS orders_created_at_idx ON public.orders (created_at);
CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON public.order_items (order_id);

-- 1) the one definition of a sale (internal)
CREATE OR REPLACE FUNCTION public.sales_bills(p_shop_id uuid, p_from date, p_to date)
 RETURNS TABLE(order_id uuid, day date, hour integer, staff_id uuid, gross numeric, discount numeric, net numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT o.id,
         (o.created_at AT TIME ZONE 'Asia/Vientiane')::date,
         EXTRACT(HOUR FROM o.created_at AT TIME ZONE 'Asia/Vientiane')::integer,
         -- staff_id on the bill is a placeholder; employee_id is who entered the PIN
         COALESCE((SELECT s.id FROM public.staff s
                   WHERE s.employee_id = o.employee_id AND s.shop_id = p_shop_id
                   ORDER BY s.is_active DESC, s.id LIMIT 1), o.staff_id),
         COALESCE(o.total_lak, 0) + COALESCE(o.discount_amount, 0),
         COALESCE(o.discount_amount, 0),
         COALESCE(o.total_lak, 0)
  FROM public.orders o
  WHERE o.status = 'paid'
    AND NOT o.is_test
    AND COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) = p_shop_id
    AND o.created_at >= p_from::timestamp AT TIME ZONE 'Asia/Vientiane'
    AND o.created_at < (p_to + 1)::timestamp AT TIME ZONE 'Asia/Vientiane'
$function$;

-- a paid bill without lines gives one row (qty 0, recipe NULL) so the lines always add up to the bills
CREATE OR REPLACE FUNCTION public.sales_lines(p_shop_id uuid, p_from date, p_to date)
 RETURNS TABLE(order_id uuid, day date, recipe_id uuid, customization text, qty integer, net numeric, cost numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH l AS (
    SELECT b.order_id, b.day, b.net AS bill_net, i.recipe_id, i.customization,
           COALESCE(i.qty, 0) AS qty,
           COALESCE(i.qty * i.unit_price_lak, 0) AS price,
           CASE WHEN i.unit_cost_lak > 0 THEN i.qty * i.unit_cost_lak END AS cost,
           sum(COALESCE(i.qty * i.unit_price_lak, 0)) OVER (PARTITION BY b.order_id) AS bill_price,
           sum(COALESCE(i.qty * i.unit_price_lak, 0)) OVER (PARTITION BY b.order_id ORDER BY i.id ROWS UNBOUNDED PRECEDING) AS running,
           row_number() OVER (PARTITION BY b.order_id ORDER BY i.id) AS rn,
           count(*) OVER (PARTITION BY b.order_id) AS n
    FROM public.sales_bills(p_shop_id, p_from, p_to) b
    LEFT JOIN public.order_items i ON i.order_id = b.order_id
  ), a AS (
    -- the last line always closes at the exact bill total
    SELECT l.*, CASE WHEN rn = n THEN bill_net
                     ELSE COALESCE(round(bill_net * running / NULLIF(bill_price, 0)), 0) END AS upto
    FROM l
  )
  SELECT order_id, day, recipe_id, customization, qty,
         upto - COALESCE(lag(upto) OVER (PARTITION BY order_id ORDER BY rn), 0), cost
  FROM a
$function$;

-- 2) what the screens read. cost / profit are NULL when no sold item has a stored cost;
--    profit covers only the items that have one (net_with_cost), items_without_cost says how many do not
CREATE OR REPLACE FUNCTION public.sales_summary(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_shop constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'pick a period of 1 to 367 days' USING ERRCODE = '22023';
  END IF;
  RETURN (
    WITH b AS MATERIALIZED (SELECT * FROM public.sales_bills(c_shop, p_from, p_to)),
    l AS MATERIALIZED (SELECT * FROM public.sales_lines(c_shop, p_from, p_to)),
    bd AS (SELECT day, count(*) AS bills, sum(gross) AS gross, sum(discount) AS discount, sum(net) AS net FROM b GROUP BY day),
    ld AS (SELECT day, sum(qty) AS items, sum(cost) AS cost, sum(net) FILTER (WHERE cost IS NOT NULL) AS net_with_cost,
                  sum(qty) FILTER (WHERE cost IS NULL) AS items_without_cost
           FROM l GROUP BY day),
    d AS (
      SELECT g::date AS day, COALESCE(bd.bills, 0) AS bills, COALESCE(ld.items, 0) AS items, COALESCE(bd.gross, 0) AS gross,
             COALESCE(bd.discount, 0) AS discount, COALESCE(bd.net, 0) AS net, ld.cost, COALESCE(ld.net_with_cost, 0) AS net_with_cost,
             ld.net_with_cost - ld.cost AS profit, COALESCE(ld.items_without_cost, 0) AS items_without_cost
      FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
      LEFT JOIN bd ON bd.day = g::date
      LEFT JOIN ld ON ld.day = g::date
    ),
    m AS (
      SELECT r.id AS recipe_id, COALESCE(r.product_name, 'เมนูที่ลบแล้ว') AS product_name, sum(l.qty) AS qty, sum(l.net) AS net,
             sum(l.cost) AS cost, COALESCE(sum(l.net) FILTER (WHERE l.cost IS NOT NULL), 0) AS net_with_cost,
             sum(l.net) FILTER (WHERE l.cost IS NOT NULL) - sum(l.cost) AS profit,
             COALESCE(sum(l.qty) FILTER (WHERE l.cost IS NULL), 0) AS items_without_cost
      FROM l LEFT JOIN public.recipes r ON r.id = l.recipe_id
      GROUP BY r.id, r.product_name
    )
    SELECT jsonb_build_object(
      'bills', sum(d.bills), 'items', sum(d.items), 'gross', sum(d.gross), 'discount', sum(d.discount), 'net', sum(d.net),
      'cost', sum(d.cost), 'net_with_cost', sum(d.net_with_cost), 'profit', sum(d.profit),
      'items_without_cost', sum(d.items_without_cost),
      'days', jsonb_agg(to_jsonb(d) ORDER BY d.day),
      'menus', (SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.qty DESC, m.product_name), '[]'::jsonb) FROM m))
    FROM d
  );
END
$function$;

-- 3) the older report functions, now on top of the same two
CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- 086: figures come from sales_summary
  v_today date  := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_days  jsonb := public.sales_summary(v_today - 1, v_today) -> 'days';
  v_t     jsonb := v_days -> 1;
BEGIN
  RETURN jsonb_build_object(
    'today_sales',     v_t -> 'net',
    'today_orders',    v_t -> 'bills',
    'today_items',     COALESCE(round((v_t ->> 'items')::numeric / NULLIF((v_t ->> 'bills')::numeric, 0), 1), 0),
    'today_profit',    COALESCE((v_t ->> 'profit')::numeric, 0),
    'yesterday_sales', v_days -> 0 -> 'net');
END
$function$;

CREATE OR REPLACE FUNCTION public.get_hourly_sales(p_date date DEFAULT NULL::date)
 RETURNS TABLE(hour integer, sales numeric, order_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_date date := COALESCE(p_date, (now() AT TIME ZONE 'Asia/Vientiane')::date);  -- 086
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);
  RETURN QUERY
  SELECT h, COALESCE(sum(b.net), 0), count(b.order_id)
  FROM generate_series(0, 23) h
  LEFT JOIN public.sales_bills('9afdd9eb-728d-4e36-8077-492c92dbef30', v_date, v_date) b ON b.hour = h
  GROUP BY h ORDER BY h;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_performance(p_days integer DEFAULT 30)
 RETURNS TABLE(recipe_id uuid, product_name text, total_qty bigint, total_sales numeric, total_cost numeric, gross_profit numeric, margin_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;  -- 086
BEGIN
  RETURN QUERY
  SELECT m.recipe_id, m.product_name, m.qty, m.net, COALESCE(m.cost, 0), COALESCE(m.profit, 0),
         COALESCE(round(m.profit / NULLIF(m.net_with_cost, 0) * 100, 1), 0)
  FROM jsonb_to_recordset(public.sales_summary(v_today - (p_days - 1), v_today) -> 'menus')
       AS m(recipe_id uuid, product_name text, qty bigint, net numeric, cost numeric, profit numeric, net_with_cost numeric)
  ORDER BY m.qty DESC, m.product_name;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_recipe_sales_history(p_recipe_id uuid, p_days integer DEFAULT 7)
 RETURNS TABLE(day date, qty bigint, sales numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;  -- 086
  v_since date := v_today - (p_days - 1);
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);
  RETURN QUERY
  SELECT g::date, COALESCE(sum(l.qty), 0)::bigint, COALESCE(sum(l.net), 0)
  FROM generate_series(v_since::timestamp, v_today::timestamp, interval '1 day') g
  LEFT JOIN public.sales_lines('9afdd9eb-728d-4e36-8077-492c92dbef30', v_since, v_today) l
    ON l.day = g::date AND l.recipe_id = p_recipe_id
  GROUP BY g ORDER BY g;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_customization_stats(p_days integer DEFAULT 7)
 RETURNS TABLE(category text, label text, cnt bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;  -- 086: counts cups, not bill lines
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);
  RETURN QUERY
  WITH l AS (
    SELECT s.customization AS c, s.qty
    FROM public.sales_lines('9afdd9eb-728d-4e36-8077-492c92dbef30', v_today - (p_days - 1), v_today) s
    WHERE s.customization <> ''
  ), x AS (
    SELECT 'sweetness'::text AS cat, CASE WHEN c LIKE '%ไม่หวาน%' THEN 'ไม่หวาน' WHEN c LIKE '%หวานน้อย%' THEN 'หวานน้อย'
                                          WHEN c LIKE '%หวาน%' THEN 'หวานปกติ' ELSE 'ไม่ระบุ' END AS lab, qty FROM l
    UNION ALL
    SELECT 'temperature', CASE WHEN c LIKE '%เย็น%' THEN 'เย็น' WHEN c LIKE '%อุ่น%' THEN 'อุ่น'
                               WHEN c LIKE '%ร้อน%' THEN 'ร้อน' ELSE 'ไม่ระบุ' END, qty FROM l
  )
  SELECT cat, lab, sum(qty)::bigint FROM x GROUP BY cat, lab ORDER BY 1, 3 DESC;
END
$function$;

-- the long bodies keep everything but their sales part, so they are edited in place
DO $edit$
DECLARE
  v_def text;
  v_new text;
  r     record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.get_menu_with_stats()',
     $o$        SUM(oi.qty * oi.unit_price_lak)       AS total_sales
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE >= v_since
      GROUP BY oi.recipe_id$o$,
     $n$        SUM(oi.net)                           AS total_sales  -- 086
      FROM public.sales_lines('9afdd9eb-728d-4e36-8077-492c92dbef30', v_since, v_since + 29) oi
      GROUP BY oi.recipe_id$n$),
    ('public.get_staff_analytics()',
     $o$        COUNT(DISTINCT o.id)::integer                    AS total_orders,
        ROUND(COALESCE(SUM(o.total_lak), 0)::numeric, 0) AS total_sales
      FROM public.orders o
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today
      GROUP BY o.staff_id$o$,
     $n$        COUNT(*)::integer         AS total_orders,  -- 086
        ROUND(SUM(o.net), 0)      AS total_sales
      FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager']) sh
      CROSS JOIN LATERAL public.sales_bills(sh, v_since, v_today) o
      GROUP BY o.staff_id$n$),
    ('public.get_staff_performance(uuid,integer)',
     $o$        COUNT(DISTINCT o.id)::integer          AS total_orders,
        COALESCE(SUM(o.total_lak), 0)::numeric AS total_sales
      FROM public.orders o
      WHERE o.staff_id = p_staff_id AND o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today$o$,
     $n$        COUNT(*)::integer            AS total_orders,  -- 086
        COALESCE(SUM(o.net), 0)      AS total_sales
      FROM public.staff st
      CROSS JOIN LATERAL public.sales_bills(st.shop_id, v_since, v_today) o
      WHERE st.id = p_staff_id AND o.staff_id = p_staff_id$n$)
  ) AS v(fn, old_part, new_part)
  LOOP
    v_def := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    CONTINUE WHEN strpos(v_def, '-- 086') > 0;
    v_new := replace(v_def, replace(r.old_part, E'\r', ''), replace(r.new_part, E'\r', ''));
    IF v_new = v_def THEN
      RAISE EXCEPTION '086: sales part of % not found', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$edit$;

-- 4) finance: say "not allowed" instead of 0. Still run with the caller's rights, so the owner-only
--    table policies keep applying (they may call real_shop_role_in, not require_real_shop_role)
CREATE OR REPLACE FUNCTION public.get_current_cash_balance()
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.real_shop_role_in(ARRAY['owner']) THEN  -- 086
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((SELECT amount_lak FROM initial_capital ORDER BY as_of_date DESC LIMIT 1), 0)
    + COALESCE((SELECT SUM(amount_lak) FROM cash_flow WHERE type = 'income'), 0)
    - COALESCE((SELECT SUM(amount_lak) FROM cash_flow WHERE type = 'expense'), 0);
END
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_flow_summary(p_start date, p_end date)
 RETURNS TABLE(total_income numeric, total_expense numeric, net numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.real_shop_role_in(ARRAY['owner']) THEN  -- 086
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    COALESCE(SUM(CASE WHEN c.type = 'income' THEN c.amount_lak END), 0),
    COALESCE(SUM(CASE WHEN c.type = 'expense' THEN c.amount_lak END), 0),
    COALESCE(SUM(CASE WHEN c.type = 'income' THEN c.amount_lak ELSE -c.amount_lak END), 0)
  FROM cash_flow c
  WHERE c.date BETWEEN p_start AND p_end;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_daily_cashflow(p_year integer, p_month integer)
 RETURNS TABLE(day date, income numeric, expense numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_first date := make_date(p_year, p_month, 1);  -- 086
BEGIN
  IF NOT public.real_shop_role_in(ARRAY['owner']) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d::date,
    COALESCE(SUM(CASE WHEN c.type = 'income' THEN c.amount_lak END), 0),
    COALESCE(SUM(CASE WHEN c.type = 'expense' THEN c.amount_lak END), 0)
  FROM generate_series(v_first::timestamp, v_first + interval '1 month - 1 day', interval '1 day') d
  LEFT JOIN cash_flow c ON c.date = d::date
  GROUP BY d
  ORDER BY d;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_flow_entries(p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, type text, category text, amount_lak numeric, description text, payment_method text, date date, notes text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.real_shop_role_in(ARRAY['owner']) THEN  -- 086
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.type, c.category, c.amount_lak, c.description, c.payment_method, c.date, c.notes, c.created_at
  FROM cash_flow c
  WHERE (p_start IS NULL OR c.date >= p_start)
    AND (p_end IS NULL OR c.date <= p_end)
    AND (p_type IS NULL OR c.type = p_type)
  ORDER BY c.date DESC, c.created_at DESC
  LIMIT p_limit OFFSET p_offset;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_budget_summary()
 RETURNS TABLE(id uuid, category text, monthly_budget_lak numeric, spent_this_month numeric, start_date date)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_first date := date_trunc('month', now() AT TIME ZONE 'Asia/Vientiane')::date;  -- 086: Lao month
BEGIN
  IF NOT public.real_shop_role_in(ARRAY['owner']) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT b.id, b.category, b.monthly_budget_lak, COALESCE(SUM(c.amount_lak), 0), b.start_date
  FROM budgets b
  LEFT JOIN cash_flow c ON c.category = b.category AND c.type = 'expense'
    AND c.date >= v_first AND c.date < v_first + interval '1 month'
  GROUP BY b.id, b.category, b.monthly_budget_lak, b.start_date
  ORDER BY b.category;
END
$function$;

-- 5) rights: the two building blocks are for the functions above only
REVOKE ALL ON FUNCTION public.sales_bills(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sales_lines(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sales_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_summary(date, date) TO authenticated, service_role;

DO $verify$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_bad
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND ((p.proname IN ('sales_bills', 'sales_lines')
          AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')))
      OR (p.proname IN ('sales_summary', 'get_dashboard_stats', 'get_hourly_sales', 'get_menu_performance', 'get_menu_with_stats',
                        'get_recipe_sales_history', 'get_customization_stats', 'get_staff_analytics', 'get_staff_performance',
                        'get_current_cash_balance', 'get_cash_flow_summary', 'get_daily_cashflow', 'get_cash_flow_entries', 'get_budget_summary')
          AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE'))));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '086: wrong rights on %', v_bad;
  END IF;
END
$verify$;
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM 'bb1076800e49ea8f5264040da74515de' THEN
    RAISE EXCEPTION '086 TEST: the embedded 086 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  -- people
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
  SELECT '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', '__086' || u || '@test.invalid', now(), now(), now()
  FROM unnest(ARRAY[c_own, c_mgr, c_cash, c_view, c_other]) u;
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__086-' || c_own, '__086 shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (c_real, c_own, '__086own@test.invalid', 'owner', true), (c_real, c_mgr, '__086mgr@test.invalid', 'manager', true),
    (c_real, c_cash, '__086cash@test.invalid', 'cashier', true), (c_real, c_view, '__086view@test.invalid', 'viewer', true),
    (v_shop2, c_other, '__086other@test.invalid', 'owner', true);
  INSERT INTO public.employees (shop_id, name, pin_hash, role) VALUES (c_real, '__086', 'x', 'cashier') RETURNING id INTO v_emp;
  -- live may create the staff row for a new employee by itself
  SELECT id INTO v_staff FROM public.staff WHERE employee_id = v_emp;
  IF v_staff IS NULL THEN
    INSERT INTO public.staff (name, shop_id, employee_id, is_active) VALUES ('__086', c_real, v_emp, true) RETURNING id INTO v_staff;
  END IF;
  SELECT staff_id INTO v_ph FROM public.orders ORDER BY created_at DESC LIMIT 1;

  s0 := pg_temp.t_json(c_own, format('SELECT public.sales_summary(%L,%L)', v_today - 1, v_today));

  -- the bills
  INSERT INTO public.recipes (product_name, price_lak, is_active, shop_id) VALUES ('__086 A', 25000, true, c_real) RETURNING id INTO r1;
  INSERT INTO public.recipes (product_name, price_lak, is_active, shop_id) VALUES ('__086 B', 20000, true, c_real) RETURNING id INTO r2;
  INSERT INTO public.recipes (product_name, price_lak, is_active, shop_id) VALUES ('__086 C', 15000, true, c_real) RETURNING id INTO r3;
  INSERT INTO public.orders (id, staff_id, employee_id, shop_id, status, is_test, subtotal_lak, discount_lak, discount_amount, total_lak, payment_method, created_at, voided_at)
  SELECT b[n], v_ph, CASE WHEN n <= 2 THEN v_emp END, CASE n WHEN 4 THEN NULL WHEN 11 THEN v_shop2 ELSE c_real END, st, tst, sub, disc, disc, sub - disc, 'cash', at,
         CASE WHEN st = 'void' THEN at + interval '1 hour' END
  FROM (VALUES
    (1,  'paid', false, 70000, 7000,  c_t0 + interval '9 hours'),          -- discount over two menus, split payment
    (2,  'paid', false, 30000, 1,     c_t0 + interval '10 hours'),         -- does not divide evenly
    (3,  'paid', false, 25000, 0,     c_t0),                               -- first instant of the Lao day
    (4,  'paid', false, 15000, 0,     c_t0 + interval '23:59:59.9'),       -- last instant, shop NULL, menu deleted later
    (5,  'paid', false, 25000, 0,     c_t0 + interval '1 day'),            -- next day
    (6,  'paid', false, 25000, 25000, c_t0 + interval '11 hours'),         -- 100% discount
    (7,  'paid', false, 20000, 0,     c_t0 + interval '11 hours'),         -- cost stored as 0
    (8,  'paid', true,  90000, 0,     c_t0 + interval '11 hours'),         -- flagged test
    (9,  'test', true,  90000, 0,     c_t0 + interval '11 hours'),
    (10, 'void', false, 90000, 0,     c_t0 + interval '11 hours'),
    (11, 'paid', false, 90000, 0,     c_t0 + interval '11 hours'),         -- another shop
    (12, 'paid', false, 5000,  0,     c_t0 + interval '12 hours'),         -- no lines
    (13, 'paid', false, 25000, 0,     c_t0 + interval '12 hours')          -- menu A without a stored cost
  ) v(n, st, tst, sub, disc, at);
  INSERT INTO public.order_items (order_id, recipe_id, qty, unit_price_lak, unit_cost_lak, customization)
  VALUES (b[1], r1, 2, 25000, 8000, 'เย็น หวานน้อย'), (b[1], r2, 1, 20000, NULL, 'ร้อน ไม่หวาน'),
         (b[2], r1, 1, 10000, 4000, NULL), (b[2], r1, 1, 10000, 4000, NULL), (b[2], r1, 1, 10000, 4000, NULL),
         (b[3], r1, 1, 25000, 8000, NULL), (b[4], r3, 1, 15000, 5000, NULL), (b[5], r1, 1, 25000, 8000, NULL),
         (b[6], r1, 1, 25000, 8000, NULL), (b[7], r2, 1, 20000, 0, NULL), (b[8], r1, 1, 90000, 8000, 'เย็น'),
         (b[9], r1, 1, 90000, 8000, 'เย็น'), (b[10], r1, 1, 90000, 8000, 'เย็น'), (b[11], r1, 1, 90000, 8000, 'เย็น'), (b[13], r1, 1, 25000, NULL, NULL);
  INSERT INTO public.order_payments (order_id, method, amount_lak)
  SELECT id, 'cash', total_lak FROM public.orders WHERE id = ANY (b) AND id <> b[1]
  UNION ALL VALUES (b[1], 'cash', 30000), (b[1], 'transfer', 33000);
  DELETE FROM public.recipes WHERE id = r3;

  -- T1 sums by hand
  s := pg_temp.t_json(c_own, format('SELECT public.sales_summary(%L,%L)', c_d, c_d));
  report := report || CASE WHEN s - 'days' - 'menus' = '{"bills":8,"items":11,"gross":215000,"discount":32001,"net":182999,"cost":49000,"net_with_cost":114999,"profit":65999,"items_without_cost":3}'::jsonb
    THEN E'\nPASS T1 day totals equal the hand calculation: sales 215000 - discounts 32001 = 182999; profit after discount 65999 on the 114999 that has a cost; 3 cups without cost; test, void, other-shop and next-day bills left out'
    ELSE E'\nFAIL T1 ' || (s - 'days' - 'menus')::text END;

  -- T2 menus
  SELECT jsonb_object_agg(m ->> 'product_name', concat_ws('/', m ->> 'qty', (m ->> 'net')::numeric::bigint, COALESCE((m ->> 'cost')::numeric::bigint::text, '-'), COALESCE((m ->> 'profit')::numeric::bigint::text, '-'), m ->> 'items_without_cost')),
         sum((m ->> 'net')::numeric) INTO j, v_n FROM jsonb_array_elements(s -> 'menus') m;
  report := report || CASE WHEN j = '{"__086 A":"8/124999/44000/55999/1","__086 B":"2/38000/-/-/2","เมนูที่ลบแล้ว":"1/20000/5000/10000/0"}'::jsonb AND v_n = 182999
    THEN E'\nPASS T2 menus add up to the same 182999 (uneven discount, deleted menu, bill without lines included); no cost = NULL, not free'
    ELSE E'\nFAIL T2 ' || j::text || ' sum ' || v_n END;

  -- T3 day edges
  s := pg_temp.t_json(c_own, format('SELECT public.sales_summary(%L,%L)', c_d - 1, c_d + 2));
  SELECT string_agg((x ->> 'net')::numeric::bigint::text, ',' ORDER BY x ->> 'day') INTO v_r FROM jsonb_array_elements(s -> 'days') x;
  report := report || CASE WHEN v_r = '0,182999,25000,0' AND (s ->> 'net')::numeric = 207999
    THEN E'\nPASS T3 days split at Lao midnight, days without sales are listed as 0' ELSE E'\nFAIL T3 ' || v_r END;

  -- T4 same bills in the drawer and in cash_flow
  SELECT (public.cash_sales_between(c_real, c_t0 - interval '1 millisecond', c_t0 + interval '1 day' - interval '1 millisecond') ->> 'total')::numeric INTO v_n;
  SELECT sum(amount_lak) INTO v_m FROM public.cash_flow WHERE reference_id = ANY (b) AND reference_id NOT IN (b[8], b[11]) AND date = c_d AND type = 'income';
  report := report || CASE WHEN v_n = 182999 AND v_m = 182999
    THEN E'\nPASS T4 (without the hand-made "paid + test" bill, which no sale can create) cash drawer total and finance income for the same bills are also 182999' ELSE E'\nFAIL T4 drawer ' || v_n || ' cash_flow ' || COALESCE(v_m, 0) END;

  -- move the same bills to today / tomorrow-as-yesterday for the reports that only know "today"
  UPDATE public.orders SET created_at = created_at + make_interval(days => v_today - c_d) WHERE id = ANY (b) AND id <> b[5];
  UPDATE public.orders SET created_at = (v_today - 1)::timestamp AT TIME ZONE 'Asia/Vientiane' WHERE id = b[5];
  s := pg_temp.t_json(c_own, format('SELECT public.sales_summary(%L,%L)', v_today - 1, v_today));
  d := s -> 'days' -> 1;
  report := report || CASE WHEN (d ->> 'net')::numeric - (s0 -> 'days' -> 1 ->> 'net')::numeric = 182999
      AND (s -> 'days' -> 0 ->> 'net')::numeric - (s0 -> 'days' -> 0 ->> 'net')::numeric = 25000
    THEN E'\nPASS T5 the same bills dated today add 182999 today and 25000 yesterday' ELSE E'\nFAIL T5 ' || d::text END;

  -- T6 every report of today gives the summary's figure
  j := pg_temp.t_json(c_own, 'SELECT public.get_dashboard_stats()');
  v_bad := '';
  IF (j ->> 'today_sales')::numeric <> (d ->> 'net')::numeric OR (j ->> 'today_orders')::numeric <> (d ->> 'bills')::numeric
     OR (j ->> 'today_profit')::numeric <> (d ->> 'profit')::numeric OR (j ->> 'yesterday_sales')::numeric <> (s -> 'days' -> 0 ->> 'net')::numeric
     OR (j ->> 'today_items')::numeric <> round((d ->> 'items')::numeric / (d ->> 'bills')::numeric, 1) THEN v_bad := v_bad || ' dashboard ' || j; END IF;
  j := pg_temp.t_json(c_own, 'SELECT jsonb_build_object(''s'', sum(sales), ''n'', sum(order_count), ''h9'', max(sales) FILTER (WHERE hour = 9)) FROM public.get_hourly_sales(NULL)');
  IF (j ->> 's')::numeric <> (d ->> 'net')::numeric OR (j ->> 'n')::numeric <> (d ->> 'bills')::numeric OR (j ->> 'h9')::numeric < 63000 THEN v_bad := v_bad || ' hourly ' || j; END IF;
  j := pg_temp.t_json(c_own, 'SELECT jsonb_build_object(''s'', sum(total_sales), ''p'', sum(gross_profit), ''nulls'', count(*) FILTER (WHERE total_cost IS NULL OR gross_profit IS NULL OR margin_pct IS NULL OR total_sales IS NULL),
                                         ''a'', max(margin_pct) FILTER (WHERE product_name = ''__086 A''), ''b'', max(margin_pct) FILTER (WHERE product_name = ''__086 B'')) FROM public.get_menu_performance(1)');
  IF (j ->> 's')::numeric <> (d ->> 'net')::numeric OR (j ->> 'p')::numeric <> (d ->> 'profit')::numeric OR j ->> 'nulls' <> '0' OR (j ->> 'a')::numeric <> 56.0 OR (j ->> 'b')::numeric <> 0 THEN v_bad := v_bad || ' menus ' || j; END IF;
  j := pg_temp.t_json(c_own, 'SELECT jsonb_object_agg(product_name, total_sales_30d::bigint || ''/'' || total_qty_30d) FROM public.get_menu_with_stats() WHERE product_name LIKE ''\_\_086%''');
  IF j <> '{"__086 A":"149999/9","__086 B":"38000/2"}' THEN v_bad := v_bad || ' menu page ' || j; END IF;
  j := pg_temp.t_json(c_own, format('SELECT jsonb_agg(sales::bigint || ''/'' || qty ORDER BY day) FROM public.get_recipe_sales_history(%L, 3)', r1));
  IF j <> '["0/0", "25000/1", "124999/8"]' THEN v_bad := v_bad || ' menu history ' || j; END IF;
  j := pg_temp.t_json(c_own, 'SELECT jsonb_build_object(''s'', COALESCE(sum(total_lak), 0), ''n'', count(*)) FROM public.get_today_orders() WHERE status = ''paid'' AND id <> ' || quote_literal(b[8]));
  IF (j ->> 's')::numeric <> (d ->> 'net')::numeric OR (j ->> 'n')::numeric <> (d ->> 'bills')::numeric THEN v_bad := v_bad || ' bill list ' || j; END IF;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T6 (same bill left out) dashboard, hourly, menu table, menu page, menu history and the POS bill list all give the same figures; old functions give no NULL'
    ELSE E'\nFAIL T6' || v_bad END;

  -- T7 staff: credited to who sold
  j := pg_temp.t_json(c_own, format('SELECT jsonb_build_object(''a'', (SELECT total_orders || ''/'' || total_sales::bigint FROM public.get_staff_analytics() WHERE staff_id = %1$L), ''p'', (SELECT total_orders || ''/'' || total_sales::bigint FROM public.get_staff_performance(%1$L, 30)))', v_staff));
  report := report || CASE WHEN j = '{"a":"2/92999","p":"2/92999"}' THEN E'\nPASS T7 both staff reports credit the person who entered the PIN (2 bills, 92999 after discount)' ELSE E'\nFAIL T7 ' || j::text END;

  -- T8 cups per choice: 2 iced + less sweet, 1 hot + no sugar; test / void / other shop not counted
  j := pg_temp.t_json(c_own, 'SELECT jsonb_object_agg(label, cnt) FROM public.get_customization_stats(1) WHERE label IN (''เย็น'', ''ร้อน'', ''หวานน้อย'', ''ไม่หวาน'')');
  report := report || CASE WHEN (j ->> 'เย็น')::int >= 2 AND (j ->> 'ร้อน')::int >= 1 AND j ->> 'หวานน้อย' IS NOT NULL
      AND (SELECT sum(qty) FROM public.sales_lines(c_real, v_today, v_today) WHERE order_id = ANY (b) AND customization LIKE '%เย็น%') = 2
    THEN E'\nPASS T8 drink choices count cups of the same bills' ELSE E'\nFAIL T8 ' || COALESCE(j::text, 'null') END;

  -- T9 who may read
  v_bad := '';
  FOR v_role IN SELECT * FROM (VALUES ('owner', c_own, true, true), ('manager', c_mgr, true, false), ('cashier', c_cash, true, false), ('viewer', c_view, true, false),
                                      ('other shop', c_other, false, false), ('anon', NULL::uuid, false, false)) v(nm, u, mem, own) LOOP
    FOREACH v_fn IN ARRAY c_member || c_owner || c_inner LOOP
      v_r := pg_temp.t_run(v_role.u, v_fn);
      IF (CASE WHEN v_fn = ANY (c_member) THEN v_role.mem WHEN v_fn = ANY (c_owner) THEN v_role.own ELSE false END) <> (v_r LIKE 'ok:%')
         OR (v_r NOT LIKE 'ok:%' AND v_r NOT LIKE 'E42501:%') THEN v_bad := v_bad || ' [' || v_role.nm || ' ' || left(v_fn, 60) || ' => ' || left(v_r, 60) || ']'; END IF;
    END LOOP;
  END LOOP;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T9 members read the sales reports as before; finance is owner only and says so instead of 0; other shop and anon refused; building blocks not callable'
    ELSE E'\nFAIL T9' || v_bad END;

  -- T10 a no-sales period and a bad period
  s := pg_temp.t_json(c_own, 'SELECT public.sales_summary(''2019-01-01'',''2019-01-02'')');
  report := report || CASE WHEN s ->> 'net' = '0' AND s ->> 'profit' IS NULL AND jsonb_array_length(s -> 'days') = 2 AND s -> 'menus' = '[]'
      AND pg_temp.t_run(c_own, 'SELECT public.sales_summary(''2020-01-02'',''2020-01-01'')') LIKE 'E22023%' AND pg_temp.t_run(c_own, 'SELECT public.sales_summary(NULL,NULL)') LIKE 'E22023%'
    THEN E'\nPASS T10 no sales = 0 with profit "no data"; a wrong period is refused' ELSE E'\nFAIL T10 ' || s::text END;

  -- T11 1,200 bills: nothing cut off at 1,000
  INSERT INTO public.orders (staff_id, shop_id, status, subtotal_lak, total_lak, created_at) SELECT v_ph, c_real, 'paid', 1000, 1000, '2018-05-05 12:00+07' FROM generate_series(1, 1200);
  s := pg_temp.t_json(c_own, 'SELECT public.sales_summary(''2018-05-05'',''2018-05-05'')');
  report := report || CASE WHEN (s ->> 'net')::numeric = 1200000 AND s ->> 'bills' = '1200' THEN E'\nPASS T11 1,200 bills in one day are all counted' ELSE E'\nFAIL T11' END;
  DELETE FROM public.cash_flow WHERE date = '2018-05-05';
  DELETE FROM public.orders WHERE created_at = '2018-05-05 12:00+07';

  -- T12 same shapes, earlier bills untouched, second run harmless, gate works
  SELECT string_agg(p.oid::regprocedure::text || pg_get_function_result(p.oid), ';' ORDER BY p.oid::regprocedure::text) INTO v_r
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'get\_%';
  v_bad := CASE WHEN v_r = v_sig0 THEN '' ELSE ' shapes changed' END;
  IF (SELECT count(*) || md5(string_agg(o::text, ';' ORDER BY id)) FROM public.orders o WHERE id <> ALL (b)) <> v_rows0 THEN v_bad := v_bad || ' earlier bills changed'; END IF;
  EXECUTE v_body;
  CREATE OR REPLACE FUNCTION public.get_dashboard_stats() RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $f$ SELECT '{}'::jsonb $f$;
  BEGIN EXECUTE v_body; v_bad := v_bad || ' gate let a different body through';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '086: public.get_dashboard_stats() is not the expected one%' THEN v_bad := v_bad || ' ' || SQLERRM; END IF; END;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T12 names, arguments and columns of every get_* function unchanged; earlier bills unchanged; second run harmless; a changed body stops the migration'
    ELSE E'\nFAIL T12' || v_bad END;

  RAISE EXCEPTION '086 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
