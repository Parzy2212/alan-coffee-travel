-- Rollback of 086: the 13 function bodies as they were on production before it (wrong figures included).
-- The site version that calls sales_summary() stops showing sales after this: roll the site back first.
BEGIN;
CREATE OR REPLACE FUNCTION public.get_budget_summary()
 RETURNS TABLE(id uuid, category text, monthly_budget_lak numeric, spent_this_month numeric, start_date date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT b.id, b.category, b.monthly_budget_lak,
    COALESCE(SUM(c.amount_lak), 0), b.start_date
  FROM budgets b
  LEFT JOIN cash_flow c ON c.category = b.category
    AND c.type = 'expense'
    AND date_trunc('month', c.date) = date_trunc('month', CURRENT_DATE)
  GROUP BY b.id, b.category, b.monthly_budget_lak, b.start_date
  ORDER BY b.category;
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_flow_entries(p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, type text, category text, amount_lak numeric, description text, payment_method text, date date, notes text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT id, type, category, amount_lak, description, payment_method, date, notes, created_at
  FROM cash_flow
  WHERE (p_start IS NULL OR date >= p_start)
    AND (p_end IS NULL OR date <= p_end)
    AND (p_type IS NULL OR type = p_type)
  ORDER BY date DESC, created_at DESC
  LIMIT p_limit OFFSET p_offset;
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_flow_summary(p_start date, p_end date)
 RETURNS TABLE(total_income numeric, total_expense numeric, net numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    COALESCE(SUM(CASE WHEN type = 'income' THEN amount_lak END), 0),
    COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_lak END), 0),
    COALESCE(SUM(CASE WHEN type = 'income' THEN amount_lak ELSE -amount_lak END), 0)
  FROM cash_flow
  WHERE date BETWEEN p_start AND p_end;
$function$;

CREATE OR REPLACE FUNCTION public.get_current_cash_balance()
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    COALESCE((SELECT amount_lak FROM initial_capital ORDER BY as_of_date DESC LIMIT 1), 0)
    + COALESCE((SELECT SUM(amount_lak) FROM cash_flow WHERE type = 'income'), 0)
    - COALESCE((SELECT SUM(amount_lak) FROM cash_flow WHERE type = 'expense'), 0);
$function$;

CREATE OR REPLACE FUNCTION public.get_customization_stats(p_days integer DEFAULT 7)
 RETURNS TABLE(category text, label text, cnt bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_since DATE:=(NOW() AT TIME ZONE 'Asia/Vientiane')::DATE-(p_days-1);
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  RETURN QUERY
  SELECT 'sweetness'::TEXT,CASE WHEN oi.customization LIKE '%ไม่หวาน%' THEN 'ไม่หวาน' WHEN oi.customization LIKE '%หวานน้อย%' THEN 'หวานน้อย' WHEN oi.customization LIKE '%หวาน%' THEN 'หวานปกติ' ELSE 'ไม่ระบุ' END,COUNT(*)::BIGINT
  FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND oi.customization IS NOT NULL AND oi.customization<>'' AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE>=v_since GROUP BY 2
  UNION ALL
  SELECT 'temperature'::TEXT,CASE WHEN oi.customization LIKE '%เย็น%' THEN 'เย็น' WHEN oi.customization LIKE '%อุ่น%' THEN 'อุ่น' WHEN oi.customization LIKE '%ร้อน%' THEN 'ร้อน' ELSE 'ไม่ระบุ' END,COUNT(*)::BIGINT
  FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND oi.customization IS NOT NULL AND oi.customization<>'' AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE>=v_since GROUP BY 2
  ORDER BY 1,3 DESC;
END;$function$;

CREATE OR REPLACE FUNCTION public.get_daily_cashflow(p_year integer, p_month integer)
 RETURNS TABLE(day date, income numeric, expense numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT d::DATE,
    COALESCE(SUM(CASE WHEN type = 'income' THEN amount_lak END), 0),
    COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_lak END), 0)
  FROM generate_series(
    make_date(p_year, p_month, 1),
    (make_date(p_year, p_month, 1) + INTERVAL '1 month - 1 day')::DATE,
    '1 day'::INTERVAL
  ) d
  LEFT JOIN cash_flow ON cash_flow.date = d::DATE
  GROUP BY d
  ORDER BY d;
$function$;

CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today          DATE    := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE;
  v_today_sales    NUMERIC := 0;
  v_today_orders   INTEGER := 0;
  v_today_items    NUMERIC := 0;
  v_today_profit   NUMERIC := 0;
  v_yest_sales     NUMERIC := 0;
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  -- Today: sales + orders
  SELECT COALESCE(SUM(total_lak), 0), COUNT(*)
  INTO   v_today_sales, v_today_orders
  FROM   orders
  WHERE  status = 'paid'
    AND  (created_at AT TIME ZONE 'Asia/Vientiane')::DATE = v_today;

  -- Today: avg items per order
  SELECT CASE WHEN v_today_orders > 0
              THEN ROUND(SUM(oi.qty)::NUMERIC / v_today_orders, 1)
              ELSE 0
         END
  INTO   v_today_items
  FROM   order_items oi
  JOIN   orders o ON o.id = oi.order_id
  WHERE  o.status = 'paid'
    AND  (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE = v_today;

  -- Today: gross profit (sales - ingredient cost)
  SELECT COALESCE(SUM(
    oi.qty * oi.unit_price_lak
    - oi.qty * COALESCE((
        SELECT SUM(ri.qty_normal * COALESCE(i.cost_per_unit, 0))
        FROM   recipe_ingredients ri
        JOIN   inventory i ON i.id = ri.inventory_id
        WHERE  ri.recipe_id = oi.recipe_id
          AND  ri.inventory_id IS NOT NULL
      ), 0)
  ), 0)
  INTO   v_today_profit
  FROM   order_items oi
  JOIN   orders o ON o.id = oi.order_id
  WHERE  o.status = 'paid'
    AND  (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE = v_today;

  -- Yesterday: sales
  SELECT COALESCE(SUM(total_lak), 0)
  INTO   v_yest_sales
  FROM   orders
  WHERE  status = 'paid'
    AND  (created_at AT TIME ZONE 'Asia/Vientiane')::DATE = v_today - 1;

  RETURN jsonb_build_object(
    'today_sales',     v_today_sales,
    'today_orders',    v_today_orders,
    'today_items',     COALESCE(v_today_items, 0),
    'today_profit',    v_today_profit,
    'yesterday_sales', v_yest_sales
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_hourly_sales(p_date date DEFAULT NULL::date)
 RETURNS TABLE(hour integer, sales numeric, order_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_date DATE:=COALESCE(p_date,(NOW() AT TIME ZONE 'Asia/Vientiane')::DATE);
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  RETURN QUERY WITH hours AS(SELECT generate_series(0,23) AS h)
  SELECT h.h::INTEGER,COALESCE(SUM(o.total_lak),0)::NUMERIC,COUNT(o.id)::BIGINT
  FROM hours h LEFT JOIN orders o ON EXTRACT(HOUR FROM o.created_at AT TIME ZONE 'Asia/Vientiane')::INTEGER=h.h AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE=v_date AND o.status='paid'
  GROUP BY h.h ORDER BY h.h;
END;$function$;

CREATE OR REPLACE FUNCTION public.get_menu_performance(p_days integer DEFAULT 30)
 RETURNS TABLE(recipe_id uuid, product_name text, total_qty bigint, total_sales numeric, total_cost numeric, gross_profit numeric, margin_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - (p_days - 1);
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  RETURN QUERY
    WITH recipe_costs AS (
      SELECT
        ri.recipe_id,
        COALESCE(SUM(ri.qty_normal * COALESCE(i.cost_per_unit, 0)), 0) AS unit_cost
      FROM recipe_ingredients ri
      JOIN inventory i ON i.id = ri.inventory_id
      WHERE ri.inventory_id IS NOT NULL
      GROUP BY ri.recipe_id
    ),
    agg AS (
      SELECT
        oi.recipe_id,
        SUM(oi.qty)::BIGINT                         AS total_qty,
        SUM(oi.qty * oi.unit_price_lak)             AS total_sales,
        SUM(oi.qty * COALESCE(rc.unit_cost, 0))     AS total_cost
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN recipe_costs rc ON rc.recipe_id = oi.recipe_id
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE >= v_since
      GROUP BY oi.recipe_id
    )
    SELECT
      r.id,
      r.product_name,
      a.total_qty,
      a.total_sales,
      a.total_cost,
      a.total_sales - a.total_cost                                            AS gross_profit,
      CASE WHEN a.total_sales > 0
           THEN ROUND((a.total_sales - a.total_cost) / a.total_sales * 100, 1)
           ELSE 0
      END                                                                     AS margin_pct
    FROM agg a
    JOIN recipes r ON r.id = a.recipe_id
    ORDER BY a.total_qty DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_with_stats()
 RETURNS TABLE(id uuid, product_name text, product_name_th text, product_name_lo text, price_lak numeric, is_active boolean, is_seasonal boolean, seasonal_note text, category text, category_id uuid, description_en text, description_th text, description_lo text, preparation_time integer, calories integer, allergens text[], cost_per_cup_lak numeric, image_url text, total_qty_30d bigint, total_sales_30d numeric, calc_cost numeric, margin_pct numeric, ingredients jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - 29;
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  RETURN QUERY
    WITH sales_30 AS (
      SELECT
        oi.recipe_id,
        SUM(oi.qty)::BIGINT                   AS total_qty,
        SUM(oi.qty * oi.unit_price_lak)       AS total_sales
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE >= v_since
      GROUP BY oi.recipe_id
    ),
    r_costs AS (
      SELECT
        ri.recipe_id,
        COALESCE(SUM(ri.qty_normal * COALESCE(i.cost_per_unit, 0)), 0) AS calc
      FROM recipe_ingredients ri
      JOIN inventory i ON i.id = ri.inventory_id
      WHERE ri.inventory_id IS NOT NULL
      GROUP BY ri.recipe_id
    ),
    r_ings AS (
      SELECT
        ri.recipe_id,
        jsonb_agg(
          jsonb_build_object(
            'id',           ri.id,
            'inventory_id', ri.inventory_id,
            'name',         i.name,
            'name_th',      i.name_th,
            'qty_required', ri.qty_normal,
            'unit',         ri.unit
          )
          ORDER BY ri.id
        ) AS ings
      FROM recipe_ingredients ri
      JOIN inventory i ON i.id = ri.inventory_id
      WHERE ri.inventory_id IS NOT NULL
      GROUP BY ri.recipe_id
    )
    SELECT
      r.id,
      r.product_name,
      r.product_name_th,
      r.product_name_lo,
      r.price_lak,
      r.is_active,
      COALESCE(r.is_seasonal, FALSE)                            AS is_seasonal,
      r.seasonal_note,
      r.category,
      r.category_id,
      r.description_en,
      r.description_th,
      r.description_lo,
      r.preparation_time,
      r.calories,
      COALESCE(r.allergens, '{}')                               AS allergens,
      r.cost_per_cup_lak,
      r.image_url,
      COALESCE(s.total_qty,   0)::BIGINT                        AS total_qty_30d,
      COALESCE(s.total_sales, 0)                                AS total_sales_30d,
      COALESCE(c.calc, 0)                                       AS calc_cost,
      CASE WHEN r.price_lak > 0
        THEN ROUND(
          (r.price_lak - COALESCE(r.cost_per_cup_lak, c.calc, 0))
          / r.price_lak * 100, 1
        )
        ELSE 0
      END                                                       AS margin_pct,
      COALESCE(ri.ings, '[]'::jsonb)                            AS ingredients
    FROM recipes r
    LEFT JOIN sales_30  s  ON s.recipe_id  = r.id
    LEFT JOIN r_costs   c  ON c.recipe_id  = r.id
    LEFT JOIN r_ings    ri ON ri.recipe_id = r.id
    ORDER BY r.product_name;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_recipe_sales_history(p_recipe_id uuid, p_days integer DEFAULT 7)
 RETURNS TABLE(day date, qty bigint, sales numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - (p_days - 1);
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083
  RETURN QUERY
    WITH dates AS (
      SELECT generate_series(
        v_since,
        (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE,
        '1 day'::INTERVAL
      )::DATE AS d
    )
    SELECT
      ds.d                                          AS day,
      COALESCE(SUM(oi.qty), 0)::BIGINT             AS qty,
      COALESCE(SUM(oi.qty * oi.unit_price_lak), 0) AS sales
    FROM dates ds
    LEFT JOIN order_items oi
      ON oi.recipe_id = p_recipe_id
    LEFT JOIN orders o
      ON o.id = oi.order_id
      AND o.status = 'paid'
      AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE = ds.d
    GROUP BY ds.d
    ORDER BY ds.d;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_staff_analytics()
 RETURNS TABLE(staff_id uuid, name text, role text, photo_url text, rating numeric, days_present integer, punctuality_pct numeric, total_hours numeric, total_orders integer, total_sales numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_since date := (now() AT TIME ZONE 'Asia/Vientiane')::date - 29;
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager']) s WHERE s IS NOT NULL) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner or manager' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH att AS (
      SELECT
        a.staff_id,
        COUNT(*) FILTER (WHERE a.status IN ('present', 'late'))::integer AS days_present,
        COUNT(*) FILTER (WHERE a.status = 'present')::integer          AS days_on_time,
        ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0)
          FILTER (WHERE a.clock_out IS NOT NULL), 0)::numeric, 2)       AS total_hours
      FROM public.attendance a
      WHERE a.date BETWEEN v_since AND v_today
      GROUP BY a.staff_id
    ),
    sales AS (
      SELECT
        o.staff_id,
        COUNT(DISTINCT o.id)::integer                    AS total_orders,
        ROUND(COALESCE(SUM(o.total_lak), 0)::numeric, 0) AS total_sales
      FROM public.orders o
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today
      GROUP BY o.staff_id
    )
    SELECT
      s.id,
      s.name,
      s.role,
      COALESCE(s.avatar_url, s.photo_url),
      COALESCE(s.rating, 5.0),
      COALESCE(att.days_present, 0),
      ROUND(CASE WHEN COALESCE(att.days_present, 0) > 0
                 THEN att.days_on_time::numeric / att.days_present * 100 ELSE 100 END, 1),
      COALESCE(att.total_hours, 0),
      COALESCE(sales.total_orders, 0),
      COALESCE(sales.total_sales, 0)
    FROM public.staff s
    LEFT JOIN att   ON att.staff_id   = s.id
    LEFT JOIN sales ON sales.staff_id = s.id
    WHERE s.is_active = TRUE
      AND s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager']))
    ORDER BY COALESCE(att.days_present, 0) DESC, s.name;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_staff_performance(p_staff_id uuid, p_days integer DEFAULT 30)
 RETURNS TABLE(days_checked integer, days_present integer, days_on_time integer, days_late integer, total_hours numeric, punctuality_pct numeric, avg_late_min numeric, total_orders integer, total_sales numeric, orders_per_hour numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_since date := (now() AT TIME ZONE 'Asia/Vientiane')::date - p_days + 1;
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner or manager' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH att AS (
      SELECT
        COUNT(*) FILTER (WHERE a.status IN ('present', 'late'))::integer AS days_present,
        COUNT(*) FILTER (WHERE a.status = 'present')::integer          AS days_on_time,
        COUNT(*) FILTER (WHERE a.status = 'late')::integer             AS days_late,
        COALESCE(SUM(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0)
          FILTER (WHERE a.clock_out IS NOT NULL), 0)::numeric           AS total_hours,
        COALESCE(AVG(a.late_minutes) FILTER (WHERE a.status = 'late'), 0)::numeric AS avg_late_min
      FROM public.attendance a
      WHERE a.staff_id = p_staff_id AND a.date BETWEEN v_since AND v_today
    ),
    sales AS (
      SELECT
        COUNT(DISTINCT o.id)::integer          AS total_orders,
        COALESCE(SUM(o.total_lak), 0)::numeric AS total_sales
      FROM public.orders o
      WHERE o.staff_id = p_staff_id AND o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today
    )
    SELECT
      p_days,
      att.days_present,
      att.days_on_time,
      att.days_late,
      ROUND(att.total_hours, 2),
      ROUND(CASE WHEN att.days_present > 0
                 THEN att.days_on_time::numeric / att.days_present * 100 ELSE 100 END, 1),
      ROUND(att.avg_late_min, 1),
      sales.total_orders,
      ROUND(sales.total_sales, 0),
      ROUND(CASE WHEN att.total_hours > 0
                 THEN sales.total_orders::numeric / att.total_hours ELSE 0 END, 2)
    FROM att, sales;
END;
$function$;

DROP FUNCTION IF EXISTS public.sales_summary(date, date);
DROP FUNCTION IF EXISTS public.sales_lines(uuid, date, date);
DROP FUNCTION IF EXISTS public.sales_bills(uuid, date, date);
-- the two indexes stay: they change no result
COMMIT;
