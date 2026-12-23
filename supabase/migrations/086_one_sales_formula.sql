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
