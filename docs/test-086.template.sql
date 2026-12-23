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
__BODY__
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '__MD5__' THEN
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
