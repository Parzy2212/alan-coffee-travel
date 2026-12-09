-- Read-only check before migration 083 (POS / customer / report functions for shop members only). Changes nothing.
-- Every "_ok" column should be true. "anon_*" columns show the holes 083 closes (expected true before 083).
-- Counts only; no customer, sales or PIN data is shown.
SELECT
  -- the 24 bodies 083 adds one line to, and the 2 SQL functions it rewrites, are the ones 083 was built on
  (SELECT bool_and((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(f)) IS NOT DISTINCT FROM m)
     FROM (VALUES
       ('public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)', '814fbd6580bec9fe57494d2548e23af0'),
       ('public.cash_session_state(uuid)', '197523df0f76dd1a5ca4abd6502e1531'), ('public.cash_session_open(uuid,text,numeric,text)', '5bb78ac60413a6633c8b77e81e63d8c0'),
       ('public.cash_session_count(uuid,text,numeric)', '957a04e2456accc15de4356fe21812b5'), ('public.cash_session_recount(uuid,text,numeric)', 'eb558fe050b851bb5d374d4d6ee9d2eb'),
       ('public.cash_session_close(uuid,text,text,text)', '17cadcec0ac2aefba7d879352d211d86'), ('public.cash_movement_add(uuid,text,text,numeric,text,text)', '7406075ccfa87888cc2deae4767050c7'),
       ('public.cash_movement_void(uuid,uuid,text,text)', '0e2bcae440b38175aeedae2589439663'), ('public.pos_discount_approve(uuid,uuid,numeric,text)', '9685cde4f9197530134cd981834df870'),
       ('public.void_order_with_approval(uuid,uuid,text,text)', 'e3bc722d8a103335ae208cbec0afab17'), ('public.pos_test_mode_start(uuid,text)', 'fa3074b2dc6ab8734ffe02abb7dd156f'),
       ('public.verify_employee_pin(uuid,text)', '550c88112a70aee9c0fd17e1fc7631e1'), ('public.pos_find_customer(text)', '105603b2af16b40458d54ffaaa0682e3'),
       ('public.upsert_customer(text,text,text,text,text[])', '0e989fadac8f37b1ef6769b577ada5af'), ('public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)', '2c70579a9530213f0e76da2d991e444e'),
       ('public.get_dashboard_stats()', '7b58011337ae2d48b3c10b72223371cf'), ('public.get_hourly_sales(date)', '3f0222f3573f9f62b0369fde6ebf071a'),
       ('public.get_menu_performance(integer)', 'bce000c998432e3b50beff0a99acc39a'), ('public.get_customization_stats(integer)', 'd09f3628d70dc73d19365d5ea8925d18'),
       ('public.get_stock_value()', 'd2313593dd7142631928e44b03f58044'), ('public.get_stock_detail()', '8bd4ae68c8eeee5a29a9312c1baabd45'),
       ('public.get_menu_with_stats()', '74e2829d7ec79b8bec169a376e5a6c98'), ('public.get_recipe_sales_history(uuid,integer)', '3c2362f21b2b31802d415896f6461937'),
       ('public.get_categories_tree()', '757f7cd1d02db15ead0e8eace32f167f'),
       ('public.pos_test_mode_state(uuid)', '2b74722001e552fac5f11ddc044878fe'), ('public.pos_test_mode_stop(uuid)', 'e790d9c717621081a6022a5fd2fcc767')) v(f, m)) AS bodies_26_ok,
  -- every function 083 names exists with the expected arguments (ALTER / GRANT would fail otherwise)
  (SELECT bool_and(to_regprocedure(f) IS NOT NULL) FROM unnest(ARRAY[
     'public.close_shift(uuid,text,numeric,numeric,numeric)', 'public.generate_receipt_number()', 'public.get_daily_queue_number()',
     'public.get_all_purchases(integer)', 'public.get_pending_purchases()', 'public.get_purchase_history(uuid,integer)',
     'public.get_my_role()', 'public.is_shop_member(uuid)', 'public.user_shop_ids()', 'public.user_shop_ids_by_role(text[])',
     'public._update_last_seen()', 'public.award_loyalty_points()', 'public.trg_fn_large_order_telegram()', 'public.trg_fn_low_stock_telegram()',
     'public._employees_set_updated_at()', 'public._notif_prefs_updated_at()', 'public.add_loyalty_points(uuid,numeric)',
     'public.calculate_recipe_cost(uuid)', 'public.cash_fmt(numeric)', 'public.fn_inventory_cost_cascades_to_recipes()',
     'public.fn_purchase_updates_inventory_cost()', 'public.get_budget_summary()', 'public.get_cash_flow_entries(date,date,text,integer,integer)',
     'public.get_cash_flow_summary(date,date)', 'public.get_current_cash_balance()', 'public.get_daily_cashflow(integer,integer)',
     'public.recalculate_all_recipe_costs()', 'public.refresh_review_aggregates()', 'public.set_updated_at()', 'public.site_settings_public_keys()',
     'public.stock_log_start()', 'public.submit_purchase_request(uuid,uuid,numeric,numeric,text,text,text)',
     'public.require_real_shop_role(text[])', 'public.notify_telegram(text,text)']) f)                                AS functions_exist_ok,
  to_regprocedure('public.require_shop_staff(uuid,text[])') IS NULL                                                   AS helper_not_there_yet_ok,
  -- the policy helpers lose anon: no policy that anon (or everyone) is subject to may call them
  NOT EXISTS (SELECT 1 FROM pg_policies WHERE roles && ARRAY['anon', 'public']::name[]
                AND COALESCE(qual, '') || COALESCE(with_check, '') ~ '(user_shop_ids|is_shop_member|get_my_role)')   AS no_anon_policy_uses_helpers_ok,
  -- nothing else in the database calls the 26 checked functions (a check would refuse a caller with no sign-in)
  NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                AND p.prosrc ~ '\m(checkout_order|cash_session_count|get_dashboard_stats|get_hourly_sales|get_menu_performance|get_customization_stats|get_stock_value|get_stock_detail|get_menu_with_stats|get_recipe_sales_history|get_categories_tree|pos_find_customer|upsert_customer|crm_upsert_customer|cash_session_state|cash_session_open|cash_session_recount|cash_session_close|cash_movement_add|cash_movement_void|pos_discount_approve|void_order_with_approval|pos_test_mode_state|pos_test_mode_start|pos_test_mode_stop|verify_employee_pin)\('
                AND p.proname NOT IN ('checkout_order', 'cash_session_count', 'get_dashboard_stats', 'get_hourly_sales', 'get_menu_performance', 'get_customization_stats', 'get_stock_value',
                                      'get_stock_detail', 'get_menu_with_stats', 'get_recipe_sales_history', 'get_categories_tree', 'pos_find_customer',
                                      'upsert_customer', 'crm_upsert_customer', 'cash_session_state', 'cash_session_open', 'cash_session_recount',
                                      'cash_session_close', 'cash_movement_add', 'cash_movement_void', 'pos_discount_approve', 'void_order_with_approval',
                                      'pos_test_mode_state', 'pos_test_mode_start', 'pos_test_mode_stop', 'verify_employee_pin'))
                                                                                                                      AS no_db_caller_of_checked_ok,
  NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')                                                   AS no_cron_ok,
  -- holes 083 closes (expected true today)
  has_function_privilege('anon', 'public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)', 'EXECUTE') AS anon_checkout,
  has_function_privilege('anon', 'public.pos_test_mode_stop(uuid)', 'EXECUTE')                                       AS anon_test_mode_stop,
  has_function_privilege('anon', 'public.get_stock_detail()', 'EXECUTE')                                             AS anon_stock_detail,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
     AND has_function_privilege('anon', p.oid, 'EXECUTE'))                                                            AS anon_definer_functions,
  -- 082 status (083 works before or after 082; README says which order)
  to_regprocedure('public.clock_in_with_pin(uuid,text,numeric,numeric,text,numeric)') IS NOT NULL                   AS info_082_ran,
  (SELECT count(*) FROM public.shop_users WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30' AND active AND role = 'cashier') AS real_shop_active_cashiers,
  (SELECT count(*) FROM public.shop_users WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30' AND active)          AS real_shop_active_members,
  (SELECT count(*) FROM public.orders)           AS orders_all,
  (SELECT count(*) FROM public.cash_sessions)    AS cash_sessions_all,
  (SELECT count(*) FROM public.customers)        AS customers_all,
  (SELECT count(*) FROM public.pos_test_windows) AS test_windows_all,
  (SELECT string_agg(tgname || '=' || tgenabled::text, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.orders'::regclass AND NOT tgisinternal) AS orders_triggers;
