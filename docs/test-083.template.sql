-- ============================================================
--  Test for migration 083 (POS money / customer / back-office report functions for signed-in shop
--  members only; anon taken off 40 functions; fixed search_path on 26)
--  CHANGES NOTHING: one DO block that always ends in an error ("083 TEST RESULTS ..."), so everything
--  rolls back, including the test sign-ins, test shop, employees, menu item, drawer session, bill,
--  customers and test-mode window. Telegram is replaced by a stub inside the block (rolled back too),
--  so no message is sent.
--  Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 083" is a copy of supabase/migrations/083_pos_and_backoffice_functions_shop_members_only.sql
--  (this file is built from docs/test-083.template.sql by scripts/build-migration-test.sh).
--  Output never shows real customer / sales data: real rows are only counted / fingerprinted (md5).
--  Money flows (drawer, sale, void, discount, test mode) run on the throw-away test shop, never on the
--  real shop's drawer or stock.
-- ============================================================
DO $test$
DECLARE
  c_real   constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_own    uuid := gen_random_uuid();
  c_mgr    uuid := gen_random_uuid();
  c_cash   uuid := gen_random_uuid();
  c_view   uuid := gen_random_uuid();
  c_off    uuid := gen_random_uuid();
  c_other  uuid := gen_random_uuid();
  c_none   uuid := gen_random_uuid();
  v_shop2  uuid;
  e2_cash  uuid;
  e2_mgr   uuid;
  v_rcp    uuid;
  v_order  jsonb;
  v_order2 jsonb;
  v_cu     uuid := gen_random_uuid();
  v_body   text;
  report   text := '';
  v_rows0  text;
  v_untouched0 text;
  v_anon0  text;
  v_fns0   text;
  v_r      text;
  v_r2     text;
  v_n      int;
  v_bad    text;
  v_sql    text;
  v_phone  text := '20' || lpad((floor(random() * 99999999))::int::text, 8, '0');
  v_notes  int;
  -- the 26 functions that get the member check, one call each with harmless arguments
  -- (%1$s = shop id literal); the 9 reports first
  c_reports constant text[] := ARRAY[
    'SELECT public.get_dashboard_stats()::text',
    'SELECT count(*) FROM public.get_hourly_sales(NULL)',
    'SELECT count(*) FROM public.get_menu_performance(7)',
    'SELECT count(*) FROM public.get_customization_stats(7)',
    'SELECT public.get_stock_value()::text',
    'SELECT count(*) FROM public.get_stock_detail()',
    'SELECT count(*) FROM public.get_menu_with_stats()',
    'SELECT count(*) FROM public.get_recipe_sales_history(gen_random_uuid(), 7)',
    'SELECT count(*) FROM public.get_categories_tree()'];
  c_pos constant text[] := ARRAY[
    'SELECT public.cash_session_state(%1$s)::text',
    'SELECT public.cash_session_open(%1$s, ''0000'', 0, NULL)::text',
    'SELECT public.cash_session_count(%1$s, ''0000'', 0)::text',
    'SELECT public.cash_session_recount(%1$s, ''0000'', 0)::text',
    'SELECT public.cash_session_close(%1$s, ''0000'', NULL, NULL)::text',
    'SELECT public.cash_movement_add(%1$s, ''0000'', ''paid_out'', 1, ''x'', NULL)::text',
    'SELECT public.cash_movement_void(%1$s, gen_random_uuid(), ''0000'', ''x'')::text',
    'SELECT public.pos_discount_approve(%1$s, gen_random_uuid(), 1, ''0000'')::text',
    'SELECT public.void_order_with_approval(gen_random_uuid(), %1$s, ''0000'', ''x'')::text',
    'SELECT public.pos_test_mode_state(%1$s)::text',
    'SELECT public.pos_test_mode_start(%1$s, ''0000'')::text',
    'SELECT public.pos_test_mode_stop(%1$s)::text',
    'SELECT count(*) FROM public.verify_employee_pin(%1$s, ''0000'')',
    'SELECT public.checkout_order(gen_random_uuid(), %1$s, NULL, ''[]''::jsonb, NULL, ''cash'', 0, 0, NULL, NULL, NULL, NULL, false, 0)::text'];
  c_cust constant text[] := ARRAY[
    'SELECT public.pos_find_customer(''2099999999'')::text',
    'SELECT public.upsert_customer(''__083'', ''__083'')::text',
    'SELECT public.crm_upsert_customer(''__083'', ''__083'')::text'];
  c_unused constant text[] := ARRAY[
    'SELECT public.close_shift(gen_random_uuid(), ''x'', 0, 0, 0)::text',
    'SELECT public.generate_receipt_number()',
    'SELECT public.get_daily_queue_number()::text',
    'SELECT public.get_all_purchases(1)::text',
    'SELECT public.get_pending_purchases()::text',
    'SELECT count(*) FROM public.get_purchase_history(gen_random_uuid(), 1)'];
  c_helpers constant text[] := ARRAY[
    'SELECT public.get_my_role()', 'SELECT public.is_shop_member(gen_random_uuid())::text',
    'SELECT count(*) FROM public.user_shop_ids()', 'SELECT count(*) FROM public.user_shop_ids_by_role(ARRAY[''owner''])'];
  -- the 40 functions 083 takes anon off, and the 10 it must leave alone
  c_forty constant text[] := ARRAY[
    'public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)',
    'public.cash_session_state(uuid)', 'public.cash_session_open(uuid,text,numeric,text)', 'public.cash_session_count(uuid,text,numeric)',
    'public.cash_session_recount(uuid,text,numeric)', 'public.cash_session_close(uuid,text,text,text)',
    'public.cash_movement_add(uuid,text,text,numeric,text,text)', 'public.cash_movement_void(uuid,uuid,text,text)',
    'public.pos_discount_approve(uuid,uuid,numeric,text)', 'public.void_order_with_approval(uuid,uuid,text,text)',
    'public.pos_test_mode_state(uuid)', 'public.pos_test_mode_start(uuid,text)', 'public.pos_test_mode_stop(uuid)',
    'public.verify_employee_pin(uuid,text)', 'public.pos_find_customer(text)', 'public.upsert_customer(text,text,text,text,text[])',
    'public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)', 'public.get_dashboard_stats()', 'public.get_hourly_sales(date)',
    'public.get_menu_performance(integer)', 'public.get_customization_stats(integer)', 'public.get_stock_value()', 'public.get_stock_detail()',
    'public.get_menu_with_stats()', 'public.get_recipe_sales_history(uuid,integer)', 'public.get_categories_tree()',
    'public.get_my_role()', 'public.is_shop_member(uuid)', 'public.user_shop_ids()', 'public.user_shop_ids_by_role(text[])',
    'public._update_last_seen()', 'public.award_loyalty_points()', 'public.trg_fn_large_order_telegram()', 'public.trg_fn_low_stock_telegram()',
    'public.close_shift(uuid,text,numeric,numeric,numeric)', 'public.generate_receipt_number()', 'public.get_daily_queue_number()',
    'public.get_all_purchases(integer)', 'public.get_pending_purchases()', 'public.get_purchase_history(uuid,integer)'];
  c_unused_sig constant text[] := ARRAY[
    'public.close_shift(uuid,text,numeric,numeric,numeric)', 'public.generate_receipt_number()', 'public.get_daily_queue_number()',
    'public.get_all_purchases(integer)', 'public.get_pending_purchases()', 'public.get_purchase_history(uuid,integer)'];
  c_ten constant text[] := ARRAY['get_queue_display', 'get_site_settings', 'get_invitation_details', 'clock_in',
    'compute_performance_score', 'toggle_staff_active', 'verify_staff_pin', 'get_staff_today_status', 'get_staff_analytics', 'get_staff_performance'];
  c_sp constant text[] := ARRAY[
    'public._employees_set_updated_at()', 'public._notif_prefs_updated_at()', 'public._update_last_seen()', 'public.add_loyalty_points(uuid,numeric)',
    'public.calculate_recipe_cost(uuid)', 'public.cash_fmt(numeric)', 'public.close_shift(uuid,text,numeric,numeric,numeric)',
    'public.fn_inventory_cost_cascades_to_recipes()', 'public.fn_purchase_updates_inventory_cost()', 'public.get_all_purchases(integer)',
    'public.get_budget_summary()', 'public.get_cash_flow_entries(date,date,text,integer,integer)', 'public.get_cash_flow_summary(date,date)',
    'public.get_current_cash_balance()', 'public.get_daily_cashflow(integer,integer)', 'public.get_pending_purchases()', 'public.is_shop_member(uuid)',
    'public.recalculate_all_recipe_costs()', 'public.refresh_review_aggregates()', 'public.set_updated_at()', 'public.site_settings_public_keys()',
    'public.stock_log_start()', 'public.submit_purchase_request(uuid,uuid,numeric,numeric,text,text,text)', 'public.trg_fn_large_order_telegram()',
    'public.trg_fn_low_stock_telegram()', 'public.upsert_customer(text,text,text,text,text[])'];
  -- live body md5 (CR removed) of the 24 functions that get one line; the same list as section 0 of 083
  c_live constant text[][] := ARRAY[
    ['public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)', '814fbd6580bec9fe57494d2548e23af0'],
    ['public.cash_session_state(uuid)', '197523df0f76dd1a5ca4abd6502e1531'], ['public.cash_session_open(uuid,text,numeric,text)', '5bb78ac60413a6633c8b77e81e63d8c0'],
    ['public.cash_session_count(uuid,text,numeric)', '957a04e2456accc15de4356fe21812b5'], ['public.cash_session_recount(uuid,text,numeric)', 'eb558fe050b851bb5d374d4d6ee9d2eb'],
    ['public.cash_session_close(uuid,text,text,text)', '17cadcec0ac2aefba7d879352d211d86'], ['public.cash_movement_add(uuid,text,text,numeric,text,text)', '7406075ccfa87888cc2deae4767050c7'],
    ['public.cash_movement_void(uuid,uuid,text,text)', '0e2bcae440b38175aeedae2589439663'], ['public.pos_discount_approve(uuid,uuid,numeric,text)', '9685cde4f9197530134cd981834df870'],
    ['public.void_order_with_approval(uuid,uuid,text,text)', 'e3bc722d8a103335ae208cbec0afab17'], ['public.pos_test_mode_start(uuid,text)', 'fa3074b2dc6ab8734ffe02abb7dd156f'],
    ['public.verify_employee_pin(uuid,text)', '550c88112a70aee9c0fd17e1fc7631e1'], ['public.pos_find_customer(text)', '105603b2af16b40458d54ffaaa0682e3'],
    ['public.upsert_customer(text,text,text,text,text[])', '0e989fadac8f37b1ef6769b577ada5af'], ['public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)', '2c70579a9530213f0e76da2d991e444e'],
    ['public.get_dashboard_stats()', '7b58011337ae2d48b3c10b72223371cf'], ['public.get_hourly_sales(date)', '3f0222f3573f9f62b0369fde6ebf071a'],
    ['public.get_menu_performance(integer)', 'bce000c998432e3b50beff0a99acc39a'], ['public.get_customization_stats(integer)', 'd09f3628d70dc73d19365d5ea8925d18'],
    ['public.get_stock_value()', 'd2313593dd7142631928e44b03f58044'], ['public.get_stock_detail()', '8bd4ae68c8eeee5a29a9312c1baabd45'],
    ['public.get_menu_with_stats()', '74e2829d7ec79b8bec169a376e5a6c98'], ['public.get_recipe_sales_history(uuid,integer)', '3c2362f21b2b31802d415896f6461937'],
    ['public.get_categories_tree()', '757f7cd1d02db15ead0e8eace32f167f']];
  i int;
  s text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  -- runs one statement as anon (p_user NULL) or as a signed-in user; returns 'ok:<value or row count>'
  -- or 'E<sqlstate>:<message>'
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_n bigint; v_st text; v_msg text;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true);
    BEGIN
      EXECUTE 'SET LOCAL ROLE ' || CASE WHEN p_user IS NULL THEN 'anon' ELSE 'authenticated' END;
      IF p_sql ~* '^\s*select' THEN
        EXECUTE p_sql INTO v_res;
        v_res := 'ok:' || COALESCE(v_res, 'null');
      ELSE
        EXECUTE p_sql;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_res := 'ok:' || v_n;
      END IF;
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      v_res := 'E' || v_st || ':' || v_msg;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_res;
  END $f$;
  -- '' when every call in p_sqls (with the shop literal) matches p_like, else the first mismatch
  CREATE FUNCTION pg_temp.t_all(p_user uuid, p_sqls text[], p_shop uuid, p_like text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE q text; r text;
  BEGIN
    FOREACH q IN ARRAY p_sqls LOOP
      r := pg_temp.t_run(p_user, format(q, quote_literal(p_shop) || '::uuid'));
      IF r NOT LIKE p_like THEN RETURN ' [' || left(q, 70) || ' => ' || left(r, 140) || ']'; END IF;
    END LOOP;
    RETURN '';
  END $f$;
  -- rights + config + body of every public function, for "nothing else changed" and "second run" checks
  CREATE FUNCTION pg_temp.t_fns(p_names text[]) RETURNS text LANGUAGE sql AS $f$
    SELECT md5(string_agg(p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, E'\r', '')) || '|' || COALESCE(p.proconfig::text, '')
             || '|' || has_function_privilege('anon', p.oid, 'EXECUTE') || has_function_privilege('authenticated', p.oid, 'EXECUTE')
             || has_function_privilege('service_role', p.oid, 'EXECUTE') || '|' || p.prosecdef || p.provolatile::text,
             ';' ORDER BY p.oid::regprocedure::text))
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p_names IS NULL OR p.proname = ANY (p_names))
  $f$;
  -- count + md5 of rows the test could reach, without its own rows
  CREATE FUNCTION pg_temp.t_rows(p_shop2 uuid) RETURNS text LANGUAGE sql AS $f$
    SELECT concat_ws('|',
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.orders t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.order_items t WHERE t.order_id IN (SELECT o.id FROM public.orders o WHERE o.shop_id IS DISTINCT FROM p_shop2)),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.cash_sessions t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.cash_movements t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.customers t WHERE t.name IS DISTINCT FROM '__083' AND t.name NOT LIKE '\_\_083%'),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.pos_test_windows t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.inventory t),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.recipes t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.employees t WHERE t.shop_id IS DISTINCT FROM p_shop2),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.scope)), '') FROM public.pin_attempts t WHERE t.scope NOT LIKE '%' || p_shop2::text))
  $f$;

  -- the real shop's bills, drawer and stock must not change: lock them for the few seconds of the test
  LOCK TABLE public.orders, public.cash_sessions, public.cash_movements, public.inventory IN SHARE ROW EXCLUSIVE MODE;

  -- telegram off for this block: notify_telegram becomes a stub that only counts (rolled back at the end)
  CREATE TEMP TABLE t083_notes (msg text) ON COMMIT DROP;
  CREATE OR REPLACE FUNCTION public.notify_telegram(p_message text, p_type text DEFAULT 'general')
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
    AS $f$ BEGIN INSERT INTO pg_temp.t083_notes VALUES (p_type); END $f$;

  -- the test shop does not exist yet: any id that matches no row stands for it here
  v_rows0 := pg_temp.t_rows(gen_random_uuid());
  v_untouched0 := pg_temp.t_fns(c_ten);
  v_fns0 := pg_temp.t_fns(NULL);
  -- what anon reads today (tables of the public site / queue screen and the 3 anon functions)
  v_anon0 := concat_ws('|',
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.site_settings'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.recipes'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.categories'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.menu_variants'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.destinations'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.guides'), 3),
    left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.get_queue_display()'), 3),
    left(pg_temp.t_run(NULL, 'SELECT public.get_site_settings()::text'), 3),
    left(pg_temp.t_run(NULL, 'SELECT public.get_invitation_details(''__083 no such token'')::text'), 3));

  -- ---- body of 083 ----
  v_body := $body$
__BODY__
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/083_pos_and_backoffice_functions_shop_members_only.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '__MD5__' THEN
    RAISE EXCEPTION '083 TEST: the embedded 083 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  -- throw-away sign-ins (no password, nobody can log in with them), a test shop with 2 employees and 1 menu item
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_own,   'authenticated', 'authenticated', '__083own@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,   'authenticated', 'authenticated', '__083mgr@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,  'authenticated', 'authenticated', '__083cash@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_view,  'authenticated', 'authenticated', '__083view@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_off,   'authenticated', 'authenticated', '__083off@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_other, 'authenticated', 'authenticated', '__083other@test.invalid', now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_none,  'authenticated', 'authenticated', '__083none@test.invalid',  now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__083-' || c_own, '__083 test shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (c_real,  c_own,   '__083own@test.invalid',   'owner',   true),
    (c_real,  c_mgr,   '__083mgr@test.invalid',   'manager', true),
    (c_real,  c_cash,  '__083cash@test.invalid',  'cashier', true),
    (c_real,  c_view,  '__083view@test.invalid',  'viewer',  true),
    (c_real,  c_off,   '__083off@test.invalid',   'manager', false),
    (v_shop2, c_other, '__083other@test.invalid', 'owner',   true),
    (NULL,    c_none,  '__083none@test.invalid',  'owner',   true);
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (v_shop2, '__083 cashier', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e2_cash;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (v_shop2, '__083 manager', extensions.crypt('5678', extensions.gen_salt('bf', 4)), 'manager', true) RETURNING id INTO e2_mgr;
  INSERT INTO public.recipes (product_name, price_lak, is_active, shop_id) VALUES ('__083 test drink', 20000, true, v_shop2) RETURNING id INTO v_rcp;

  -- T1 rights
  SELECT string_agg(f, ', ') INTO v_bad FROM unnest(c_forty) f
  WHERE has_function_privilege('anon', f, 'EXECUTE') OR NOT has_function_privilege('service_role', f, 'EXECUTE')
     OR has_function_privilege('authenticated', f, 'EXECUTE') = (f = ANY (c_unused_sig));
  report := report || CASE WHEN v_bad IS NULL AND array_length(c_forty, 1) = 40
      AND NOT has_function_privilege('anon', 'public.require_shop_staff(uuid,text[])', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.require_shop_staff(uuid,text[])', 'EXECUTE')
      AND (SELECT prosecdef AND proconfig = ARRAY['search_path=public, pg_temp'] FROM pg_proc WHERE oid = 'public.require_shop_staff(uuid,text[])'::regprocedure)
      AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
                        AND has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT (p.proname = ANY (c_ten)))
      AND pg_temp.t_fns(c_ten) = v_untouched0
    THEN E'\nPASS T1 anon executes none of the 40; authenticated keeps 34 and loses the 6 unused ones; service_role all 40; require_shop_staff internal; the only SECURITY DEFINER functions anon still runs are the 3 meant for it + the 7 left to 082 (those 10 unchanged)'
    ELSE E'\nFAIL T1 rights: ' || COALESCE(v_bad, 'other') END;

  -- T2 bodies: one check line right after the top-level BEGIN, the rest exactly the live body
  v_bad := NULL;
  FOR i IN 1 .. array_length(c_live, 1) LOOP
    SELECT replace(prosrc, E'\r', '') INTO s FROM pg_proc WHERE oid = c_live[i][1]::regprocedure;
    IF (SELECT count(*) FROM regexp_matches(s, '-- 083', 'g')) <> 1
       OR s !~ E'\nBEGIN[ \t]*\n  PERFORM public\\.require_(shop_staff|real_shop_role)\\([^\n]*\\);  -- 083\n'
       OR md5(regexp_replace(s, E'\n  PERFORM public\\.require_[a-z_]+\\([^\n]*\\);  -- 083\n', E'\n')) <> c_live[i][2] THEN
      v_bad := concat_ws(', ', v_bad, c_live[i][1]);
    END IF;
  END LOOP;
  report := report || CASE WHEN v_bad IS NULL
      AND (SELECT bool_and(l.lanname = 'plpgsql' AND strpos(p.prosrc, 'PERFORM public.require_shop_staff(p_shop_id') > 0)
           FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid IN ('public.pos_test_mode_state(uuid)'::regprocedure, 'public.pos_test_mode_stop(uuid)'::regprocedure))
      AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%require_shop_staff(p_shop_id%') = 14
      AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%require_shop_staff(''9afdd9eb-728d-4e36-8077-492c92dbef30''%') = 3
      AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%require_real_shop_role(ARRAY[''owner'', ''manager'', ''cashier'', ''viewer''])%  -- 083%') = 9
    THEN E'\nPASS T2 24 live bodies got exactly one check line right after the top BEGIN, rest byte-identical to production (md5 without that line); pos_test_mode_state / stop now plpgsql with the check first; 14 shop-argument + 3 customer + 9 report checks'
    ELSE E'\nFAIL T2 bodies: ' || COALESCE(v_bad, 'counts') END;

  -- T3 search_path on 26, clock_in (082's) not touched
  SELECT string_agg(f, ', ') INTO v_bad FROM unnest(c_sp) f
  WHERE (SELECT proconfig FROM pg_proc WHERE oid = f::regprocedure) IS DISTINCT FROM ARRAY['search_path=public, pg_temp'];
  report := report || CASE WHEN v_bad IS NULL AND array_length(c_sp, 1) = 26
      AND (SELECT proconfig FROM pg_proc WHERE proname = 'clock_in' AND pronamespace = 'public'::regnamespace) IS NULL
      AND public.cash_fmt(1234567) IS NOT NULL AND array_length(public.site_settings_public_keys(), 1) > 0
      AND pg_temp.t_run(c_own, 'SELECT count(*) FROM public.get_budget_summary()') LIKE 'ok:%'
      AND pg_temp.t_run(c_own, format('SELECT count(*) FROM public.calculate_recipe_cost(%L)', (SELECT id FROM public.recipes WHERE shop_id IS DISTINCT FROM v_shop2 ORDER BY id LIMIT 1))) LIKE 'ok:%'
    THEN E'\nPASS T3 search_path = public, pg_temp on 26 functions (clock_in left to 082); cash_fmt, site_settings_public_keys, get_budget_summary, calculate_recipe_cost still run'
    ELSE E'\nFAIL T3 search_path: ' || COALESCE(v_bad, 'a function no longer runs') END;

  -- T4 signed out (anon): every directly callable one of the 40 is refused
  v_r := pg_temp.t_all(NULL, c_reports || c_pos || c_cust || c_unused || c_helpers, c_real, 'E42501:permission denied for function%');
  report := report || CASE WHEN v_r = ''
    THEN E'\nPASS T4 signed out (public key): all 36 callable functions refused with permission denied (9 reports, 14 POS, 3 customer, 6 unused, 4 helpers); the 4 trigger functions cannot be called directly anyway'
    ELSE E'\nFAIL T4 anon' || v_r END;

  -- T5 a signed-in owner of ANOTHER shop (anyone can sign up and open one)
  v_r := pg_temp.t_all(c_other, c_pos || c_cust, c_real, 'E42501:NOT\_SHOP\_STAFF%')
      || pg_temp.t_all(c_other, c_reports, c_real, 'E42501:%')
      || pg_temp.t_all(c_other, c_unused, c_real, 'E42501:permission denied%');
  report := report || CASE WHEN v_r = ''
    THEN E'\nPASS T5 owner of another shop: 14 POS functions on the real shop + 3 customer functions refused (NOT_SHOP_STAFF), 9 reports refused (42501), 6 unused refused'
    ELSE E'\nFAIL T5 other shop' || v_r END;

  -- T6 owner row with an empty shop_id, and an inactive manager of the real shop
  v_r := pg_temp.t_all(c_none, c_pos || c_cust, c_real, 'E42501:NOT\_SHOP\_STAFF%') || pg_temp.t_all(c_none, c_reports, c_real, 'E42501:%')
      || pg_temp.t_all(c_off, c_pos || c_cust, c_real, 'E42501:NOT\_SHOP\_STAFF%') || pg_temp.t_all(c_off, c_reports, c_real, 'E42501:%')
      || pg_temp.t_all(c_none, ARRAY['SELECT public.pos_test_mode_state(NULL)::text', 'SELECT public.cash_session_state(NULL)::text'], c_real, 'E42501:NOT\_SHOP\_STAFF%');
  report := report || CASE WHEN v_r = ''
    THEN E'\nPASS T6 an owner row with empty shop_id and an inactive manager are refused by all 26 checks; a NULL shop is refused'
    ELSE E'\nFAIL T6 null / inactive' || v_r END;

  -- T7 viewer of the real shop: reports yes, POS / customers no
  v_r := pg_temp.t_all(c_view, c_reports, c_real, 'ok:%') || pg_temp.t_all(c_view, c_pos || c_cust, c_real, 'E42501:NOT\_SHOP\_STAFF%');
  report := report || CASE WHEN v_r = ''
    THEN E'\nPASS T7 viewer of the real shop: 9 reports work, 14 POS + 3 customer functions refused'
    ELSE E'\nFAIL T7 viewer' || v_r END;

  -- T8 cashier / manager / owner of the real shop pass the check (calls that only read, or touch test rows)
  v_r := '';
  FOREACH s IN ARRAY ARRAY[c_cash::text, c_mgr::text, c_own::text] LOOP
    v_r := v_r || pg_temp.t_all(s::uuid, c_reports, c_real, 'ok:%')
      || pg_temp.t_all(s::uuid, ARRAY['SELECT public.cash_session_state(%1$s)::text', 'SELECT public.pos_test_mode_state(%1$s)::text'], c_real, 'ok:%')
      || CASE WHEN pg_temp.t_run(s::uuid, 'SELECT public.pos_find_customer(''2099999999'')::text') ~ '^(ok:|EP0001:LOOKUP_PAUSED)' THEN '' ELSE ' [find]' END;
  END LOOP;
  v_r := v_r
    || CASE WHEN pg_temp.t_run(c_cash, format('SELECT (public.upsert_customer(%L, ''__083 a''))->>''name''', v_phone)) = 'ok:__083 a' THEN '' ELSE ' [upsert_customer]' END
    || CASE WHEN pg_temp.t_run(c_cash, format('SELECT (public.crm_upsert_customer(%L, ''__083 b''))->>''name''', '1' || v_phone)) = 'ok:__083 b' THEN '' ELSE ' [crm_upsert_customer]' END
    || CASE WHEN pg_temp.t_run(c_cash, format('SELECT (public.pos_find_customer(%L))->>''name''', v_phone)) ~ '^(ok:__083 a$|EP0001:LOOKUP_PAUSED)' THEN '' ELSE ' [find created]' END;
  report := report || CASE WHEN v_r = ''
    THEN E'\nPASS T8 cashier, manager and owner of the real shop: 9 reports, drawer state, test-mode state and customer lookup work; a cashier creates a customer with upsert_customer and crm_upsert_customer and finds it by phone'
    ELSE E'\nFAIL T8 real-shop staff' || v_r END;

  -- T9 cash drawer on the test shop by its owner; a cashier of the real shop cannot touch it
  v_r := pg_temp.t_run(c_cash, format('SELECT public.cash_session_open(%L, ''1234'', 0, NULL)::text', v_shop2));
  v_r2 := pg_temp.t_run(c_other, format('SELECT public.cash_session_open(%L, ''1234'', 100000, NULL)->>''ok''', v_shop2))
       || pg_temp.t_run(c_other, format('SELECT public.cash_movement_add(%L, ''1234'', ''paid_out'', 5000, ''__083 ice'', NULL)->>''ok''', v_shop2))
       || pg_temp.t_run(c_other, format('SELECT public.cash_session_state(%L)->''session''->>''status''', v_shop2))
       || pg_temp.t_run(c_other, format('SELECT public.cash_session_count(%L, ''1234'', 95000)->>''ok''', v_shop2))
       || pg_temp.t_run(c_other, format('SELECT public.cash_session_close(%L, ''1234'', NULL, ''5678'')->>''ok''', v_shop2))
       || pg_temp.t_run(c_other, format('SELECT public.cash_session_open(%L, ''9999'', 95000, NULL)->>''error''', v_shop2));
  report := report || CASE WHEN v_r LIKE 'E42501:NOT\_SHOP\_STAFF%' AND v_r2 = 'ok:trueok:trueok:openok:trueok:trueok:invalid_pin'
    THEN E'\nPASS T9 test shop owner: open drawer -> paid out -> state open -> count -> close with manager PIN all work; wrong PIN still answered as invalid_pin; a real-shop cashier cannot open the test shop''s drawer (NOT_SHOP_STAFF)'
    ELSE E'\nFAIL T9 drawer: ' || left(v_r, 80) || ' / ' || left(v_r2, 300) END;

  -- T10 sale, same bill sent again, discount approval, void, verify_employee_pin on the test shop
  BEGIN
    v_sql := format('SELECT public.checkout_order(%L, %L, %L, %L::jsonb, NULL, ''cash'', 20000, 0, NULL, NULL, NULL, NULL, false, 20000)::text',
                    v_cu, v_shop2, e2_cash, jsonb_build_array(jsonb_build_object('recipe_id', v_rcp, 'qty', 1)));
    v_r := pg_temp.t_run(c_other, v_sql);
    v_order := substr(v_r, 4)::jsonb;
    v_r2 := pg_temp.t_run(c_other, v_sql);
    v_order2 := substr(v_r2, 4)::jsonb;
    v_r := pg_temp.t_run(c_cash, replace(v_sql, v_cu::text, gen_random_uuid()::text))
        || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_discount_approve(%L, gen_random_uuid(), 1000, ''5678'')->>''ok''', v_shop2))
        || '#' || pg_temp.t_run(c_other, format('SELECT count(*) FROM public.verify_employee_pin(%L, ''5678'')', v_shop2))
        || '#' || pg_temp.t_run(c_cash, format('SELECT public.void_order_with_approval(%L, %L, ''5678'', ''__083'')::text', v_order->>'order_id', v_shop2))
        || '#' || pg_temp.t_run(c_other, format('SELECT public.void_order_with_approval(%L, %L, ''5678'', ''__083 test'')->>''ok''', v_order->>'order_id', v_shop2));
    -- read in its own statement: a subquery in the line above would see the snapshot taken before the void
    v_r := v_r || '#' || (SELECT status FROM public.orders WHERE id = (v_order->>'order_id')::uuid);
    report := report || CASE WHEN (v_order->>'total_lak')::numeric = 20000 AND v_order2->>'order_id' = v_order->>'order_id'
        AND (SELECT count(*) FROM public.orders WHERE client_uuid = v_cu) = 1
        AND v_r LIKE 'E42501:NOT\_SHOP\_STAFF%#ok:true#ok:1#E42501:NOT\_SHOP\_STAFF%#ok:true#void'
      THEN E'\nPASS T10 test shop owner sells (total 20000), the same bill sent twice is one bill, a discount is approved, verify_employee_pin finds the manager, the bill is voided with the manager PIN; a real-shop cashier can neither sell nor void in the test shop'
      ELSE E'\nFAIL T10 sale: ' || left(COALESCE(v_order::text, 'null'), 120) || ' / ' || left(v_r, 400) END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T10 sale: ' || SQLERRM || ' / ' || left(COALESCE(v_r, ''), 200);
  END;

  -- T11 test mode: stopping it now needs a member of that shop
  v_r := pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_start(%L, ''5678'')->>''ok''', v_shop2))
      || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_state(%L)->>''on''', v_shop2))
      || '#' || left(pg_temp.t_run(c_cash, format('SELECT public.pos_test_mode_stop(%L)::text', v_shop2)), 21)
      || '#' || left(pg_temp.t_run(NULL, format('SELECT public.pos_test_mode_stop(%L)::text', v_shop2)), 28)
      || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_state(%L)->>''on''', v_shop2))
      || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_stop(%L)->>''stopped''', v_shop2))
      || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_state(%L)->>''on''', v_shop2))
      || '#' || pg_temp.t_run(c_other, format('SELECT public.pos_test_mode_stop(%L)::text', v_shop2));
  report := report || CASE WHEN v_r = 'ok:true#ok:true#E42501:NOT_SHOP_STAFF#E42501:permission denied for#ok:true#ok:1#ok:false#ok:{"ok": true, "stopped": 0}'
    THEN E'\nPASS T11 test mode: started with the manager PIN; a cashier of another shop and a signed-out caller can no longer stop it (still on); the shop''s owner stops it (stopped 1, then off; a second stop = stopped 0, same answer shape as before)'
    ELSE E'\nFAIL T11 test mode: ' || v_r END;

  -- T12 what anon may still do is unchanged (public site tables, queue screen, site settings, invitation link)
  report := report || CASE WHEN concat_ws('|',
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.site_settings'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.recipes'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.categories'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.menu_variants'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.destinations'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.guides'), 3),
      left(pg_temp.t_run(NULL, 'SELECT count(*) FROM public.get_queue_display()'), 3),
      left(pg_temp.t_run(NULL, 'SELECT public.get_site_settings()::text'), 3),
      left(pg_temp.t_run(NULL, 'SELECT public.get_invitation_details(''__083 no such token'')::text'), 3)) = v_anon0
      AND v_anon0 LIKE '%|ok:|ok:|ok:'
    THEN E'\nPASS T12 anon reads the same as before (site_settings, recipes, categories, menu_variants, destinations, guides: ' || v_anon0 || '); queue screen, site settings and invitation link still work signed out'
    ELSE E'\nFAIL T12 anon before ' || v_anon0 || ' -> changed' END;

  -- T13 a trigger still fires for a role without EXECUTE on its function (anon, after the revoke)
  BEGIN
    CREATE TEMP TABLE t083_trg (user_id uuid) ON COMMIT DROP;
    CREATE TRIGGER t083_trg AFTER INSERT ON pg_temp.t083_trg FOR EACH ROW EXECUTE FUNCTION public._update_last_seen();
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO anon', pg_my_temp_schema()::regnamespace);
    GRANT INSERT ON pg_temp.t083_trg TO anon;
    v_r := pg_temp.t_run(NULL, 'INSERT INTO pg_temp.t083_trg VALUES (gen_random_uuid())');
    report := report || CASE WHEN v_r = 'ok:1' AND NOT has_function_privilege('anon', 'public._update_last_seen()', 'EXECUTE')
      THEN E'\nPASS T13 anon (no EXECUTE on _update_last_seen any more) still fires a trigger using it: the revoke does not stop triggers'
      ELSE E'\nFAIL T13 trigger: ' || v_r END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T13 trigger: ' || SQLERRM;
  END;

  -- T14 second run changes nothing
  v_r := pg_temp.t_fns(NULL);
  BEGIN
    EXECUTE v_body;
    report := report || CASE WHEN pg_temp.t_fns(NULL) = v_r
      THEN E'\nPASS T14 second run of 083 changes nothing (bodies, config and rights of every public function identical)'
      ELSE E'\nFAIL T14 second run changed something' END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T14 second run: ' || SQLERRM;
  END;

  -- T15 nothing outside the 40 + 26 + helper changed; existing rows unchanged
  SELECT count(*) INTO v_notes FROM pg_temp.t083_notes;
  report := report || CASE WHEN pg_temp.t_rows(v_shop2) = v_rows0
    THEN E'\nPASS T15 rows that existed before are unchanged: orders ' || split_part(split_part(v_rows0, '|', 1), ':', 1) || ', items ' || split_part(split_part(v_rows0, '|', 2), ':', 1)
         || ', drawer sessions ' || split_part(split_part(v_rows0, '|', 3), ':', 1) || ', drawer movements ' || split_part(split_part(v_rows0, '|', 4), ':', 1)
         || ', customers ' || split_part(split_part(v_rows0, '|', 5), ':', 1) || ', test windows ' || split_part(split_part(v_rows0, '|', 6), ':', 1)
         || ', stock ' || split_part(split_part(v_rows0, '|', 7), ':', 1) || ', menu ' || split_part(split_part(v_rows0, '|', 8), ':', 1)
         || ', employees ' || split_part(split_part(v_rows0, '|', 9), ':', 1) || ', PIN counters ' || split_part(split_part(v_rows0, '|', 10), ':', 1)
         || ' (telegram stubbed: ' || v_notes || ' messages not sent)'
    ELSE E'\nFAIL T15 existing rows changed: ' || v_rows0 || ' -> ' || pg_temp.t_rows(v_shop2) END;

  -- T16 the gate: a body that differs from production stops 083 before any change
  v_n := 0;
  CREATE OR REPLACE FUNCTION public.pos_test_mode_stop(p_shop_id uuid) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{}'::jsonb $f$;
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '083: public.pos_test_mode_stop(uuid) is not the expected one%' THEN v_n := v_n + 1; END IF; END;
  CREATE OR REPLACE FUNCTION public.get_hourly_sales(p_date date DEFAULT NULL::date) RETURNS TABLE(hour integer, sales numeric, order_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $f$ BEGIN RETURN; END; $f$;
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '083: public.get_hourly_sales(date) is not the expected one%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN v_n = 2 AND (SELECT prosrc FROM pg_proc WHERE oid = 'public.get_hourly_sales(date)'::regprocedure) LIKE '%RETURN;%'
    THEN E'\nPASS T16 a changed body (get_hourly_sales, pos_test_mode_stop) stops the migration before any change'
    ELSE E'\nFAIL T16 gate refused ' || v_n || ' of 2' END;

  RAISE EXCEPTION '083 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
