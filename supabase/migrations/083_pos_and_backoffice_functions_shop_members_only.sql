-- ============================================================
--  083 — POS money / customer / back-office report functions for signed-in shop members only
--
--  Live on production after 081 (checked 2026-12-08/09 read-only; same bodies as the local copy):
--    * 50 SECURITY DEFINER functions are executable by anon (the public key in the JS bundle). 082 closes 7
--      of them (clock_in, compute_performance_score, toggle_staff_active, verify_staff_pin,
--      get_staff_today_status, get_staff_analytics, get_staff_performance); 3 are meant for anon
--      (get_queue_display = queue screen, get_site_settings = public keys only, get_invitation_details =
--      invitation link before sign-in). 083 handles the other 40 and does not touch those 10.
--    * With the public key alone anyone can: read menu + prices + costs, every stock row, purchases,
--      sales / profit, the cash drawer state of any shop; sell (checkout_order), run the cash drawer,
--      approve a discount, void a bill, start test mode with a PIN only; STOP test mode of any shop with
--      no check at all; find customers by phone and create / overwrite customers with no check.
--    * A signed-in account of ANOTHER shop (anyone can sign up and open a shop) can do the same, so taking
--      anon away alone is not enough: each function checks the caller is a member of the shop.
--    * 27 functions have no fixed search_path (Supabase advisor 0011).
--  After 083 ("member" = active shop_users row of that shop with one of the roles named):
--    * POS, shop given as p_shop_id (14): checkout_order, cash_session_state / open / count / recount /
--      close, cash_movement_add / void, pos_discount_approve, void_order_with_approval,
--      pos_test_mode_state / start / stop, verify_employee_pin -> owner / manager / cashier of p_shop_id,
--      else 42501 'NOT_SHOP_STAFF: ...'. The PIN checks inside stay as they are.
--    * POS customers, no shop argument (3): pos_find_customer, upsert_customer, crm_upsert_customer ->
--      owner / manager / cashier of the real shop (customers have no shop column in use; same real-shop
--      pin as 051 / 052 / 065), else 42501 'NOT_SHOP_STAFF: ...'.
--    * Back-office reports, no shop argument (9): get_dashboard_stats, get_hourly_sales,
--      get_menu_performance, get_customization_stats, get_stock_value, get_stock_detail,
--      get_menu_with_stats, get_recipe_sales_history, get_categories_tree -> owner / manager / cashier /
--      viewer of the real shop (require_real_shop_role, as since 057), else 42501.
--    * Not called by the app or by any other function except as table owner (6): close_shift,
--      generate_receipt_number, get_daily_queue_number, get_all_purchases, get_pending_purchases,
--      get_purchase_history -> service_role only (callers inside SECURITY DEFINER functions run as owner).
--    * Policy helpers and trigger functions (8): get_my_role, is_shop_member, user_shop_ids,
--      user_shop_ids_by_role, _update_last_seen, award_loyalty_points, trg_fn_large_order_telegram,
--      trg_fn_low_stock_telegram -> anon removed, authenticated kept (no anon / public policy uses the
--      helpers, checked live; a trigger needs no EXECUTE right of the user firing it).
--    * search_path = public, pg_temp on the 27 advisor functions except clock_in (one of 082's 7): 26.
--      None of their bodies names an object outside public (auth.uid() is schema-qualified).
--  How the 24 plpgsql functions get their check: their live body is taken with pg_get_functiondef and one
--  line "PERFORM public.require_...(...);  -- 083" is put right after the first line "BEGIN" (the top
--  block, before any read or write). The rest of each body stays byte for byte as live; section 0
--  refuses to run unless each body (without that line) has the md5 checked on production.
--  pos_test_mode_state / pos_test_mode_stop are SQL functions (no BEGIN): rewritten in plpgsql, same
--  result, with the check first.
--  The app must call all of these with the signed-in session (authClient), pushed in the same sitting:
--  see office/migrations-ready/083/README.md. The 3 AI edge functions (alan-insights, alan-quests,
--  anomaly-detector) call report functions with the anon key: after 083 they get 42501, which they do not
--  check, so they work on empty data. A redeploy alone does not fix it (no auth.uid() with the anon or the
--  service key): they must pass the signed-in user's token on. Last used 2026-05-01.
--  Not touched: the 10 functions above, table policies, table / column grants, data rows (no UPDATE /
--  DELETE), function bodies other than the added line, PIN counters and limits.
--  Safe to run more than once.
-- ============================================================

-- 0) every body 083 edits must be the one checked on production (or already carry the 083 line)
DO $chk$
DECLARE
  v_fn  text;
  v_md5 text;
  v_src text;
BEGIN
  FOR v_fn, v_md5 IN VALUES
    ('public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)', '814fbd6580bec9fe57494d2548e23af0'),
    ('public.cash_session_state(uuid)', '197523df0f76dd1a5ca4abd6502e1531'),
    ('public.cash_session_open(uuid,text,numeric,text)', '5bb78ac60413a6633c8b77e81e63d8c0'),
    ('public.cash_session_count(uuid,text,numeric)', '957a04e2456accc15de4356fe21812b5'),
    ('public.cash_session_recount(uuid,text,numeric)', 'eb558fe050b851bb5d374d4d6ee9d2eb'),
    ('public.cash_session_close(uuid,text,text,text)', '17cadcec0ac2aefba7d879352d211d86'),
    ('public.cash_movement_add(uuid,text,text,numeric,text,text)', '7406075ccfa87888cc2deae4767050c7'),
    ('public.cash_movement_void(uuid,uuid,text,text)', '0e2bcae440b38175aeedae2589439663'),
    ('public.pos_discount_approve(uuid,uuid,numeric,text)', '9685cde4f9197530134cd981834df870'),
    ('public.void_order_with_approval(uuid,uuid,text,text)', 'e3bc722d8a103335ae208cbec0afab17'),
    ('public.pos_test_mode_start(uuid,text)', 'fa3074b2dc6ab8734ffe02abb7dd156f'),
    ('public.verify_employee_pin(uuid,text)', '550c88112a70aee9c0fd17e1fc7631e1'),
    ('public.pos_find_customer(text)', '105603b2af16b40458d54ffaaa0682e3'),
    ('public.upsert_customer(text,text,text,text,text[])', '0e989fadac8f37b1ef6769b577ada5af'),
    ('public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)', '2c70579a9530213f0e76da2d991e444e'),
    ('public.get_dashboard_stats()', '7b58011337ae2d48b3c10b72223371cf'),
    ('public.get_hourly_sales(date)', '3f0222f3573f9f62b0369fde6ebf071a'),
    ('public.get_menu_performance(integer)', 'bce000c998432e3b50beff0a99acc39a'),
    ('public.get_customization_stats(integer)', 'd09f3628d70dc73d19365d5ea8925d18'),
    ('public.get_stock_value()', 'd2313593dd7142631928e44b03f58044'),
    ('public.get_stock_detail()', '8bd4ae68c8eeee5a29a9312c1baabd45'),
    ('public.get_menu_with_stats()', '74e2829d7ec79b8bec169a376e5a6c98'),
    ('public.get_recipe_sales_history(uuid,integer)', '3c2362f21b2b31802d415896f6461937'),
    ('public.get_categories_tree()', '757f7cd1d02db15ead0e8eace32f167f')
  LOOP
    SELECT replace(prosrc, E'\r', '') INTO v_src FROM pg_proc WHERE oid = to_regprocedure(v_fn);
    v_src := regexp_replace(v_src, E'\n  PERFORM public\\.require_[a-z_]+\\([^\n]*\\);  -- 083\n', E'\n');
    IF md5(v_src) IS DISTINCT FROM v_md5 THEN
      RAISE EXCEPTION '083: % is not the expected one, nothing changed (body md5 %)', v_fn, md5(v_src);
    END IF;
  END LOOP;
  FOR v_fn, v_md5 IN VALUES
    ('public.pos_test_mode_state(uuid)', '2b74722001e552fac5f11ddc044878fe'),
    ('public.pos_test_mode_stop(uuid)', 'e790d9c717621081a6022a5fd2fcc767')
  LOOP
    SELECT md5(replace(prosrc, E'\r', '')) INTO v_src FROM pg_proc WHERE oid = to_regprocedure(v_fn);
    IF v_src IS DISTINCT FROM v_md5 AND strpos((SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure(v_fn)), 'require_shop_staff') = 0 THEN
      RAISE EXCEPTION '083: % is not the expected one, nothing changed (body md5 %)', v_fn, v_src;
    END IF;
  END LOOP;
  IF to_regprocedure('public.require_real_shop_role(text[])') IS NULL OR to_regprocedure('public.user_shop_ids_by_role(text[])') IS NULL THEN
    RAISE EXCEPTION '083: require_real_shop_role / user_shop_ids_by_role missing, nothing changed';
  END IF;
END
$chk$;

-- 1) the check for functions that name their shop; only other SECURITY DEFINER functions call it
CREATE OR REPLACE FUNCTION public.require_shop_staff(p_shop_id uuid, p_roles text[])
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_shop_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(p_roles) s WHERE s = p_shop_id) THEN
    RAISE EXCEPTION 'NOT_SHOP_STAFF: sign in on this device with an account of this shop' USING ERRCODE = '42501';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.require_shop_staff(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.require_shop_staff(uuid, text[]) TO service_role;

-- 2) one check line right after the top-level BEGIN of each live body
DO $guard$
DECLARE
  v_fn   text;
  v_line text;
  v_def  text;
  v_new  text;
  c_pos  constant text := $l$  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083$l$;
  c_cust constant text := $l$  PERFORM public.require_shop_staff('9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid, ARRAY['owner', 'manager', 'cashier']);  -- 083$l$;
  c_rep  constant text := $l$  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager', 'cashier', 'viewer']);  -- 083$l$;
BEGIN
  FOR v_fn, v_line IN VALUES
    ('public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)', c_pos),
    ('public.cash_session_state(uuid)', c_pos),
    ('public.cash_session_open(uuid,text,numeric,text)', c_pos),
    ('public.cash_session_count(uuid,text,numeric)', c_pos),
    ('public.cash_session_recount(uuid,text,numeric)', c_pos),
    ('public.cash_session_close(uuid,text,text,text)', c_pos),
    ('public.cash_movement_add(uuid,text,text,numeric,text,text)', c_pos),
    ('public.cash_movement_void(uuid,uuid,text,text)', c_pos),
    ('public.pos_discount_approve(uuid,uuid,numeric,text)', c_pos),
    ('public.void_order_with_approval(uuid,uuid,text,text)', c_pos),
    ('public.pos_test_mode_start(uuid,text)', c_pos),
    ('public.verify_employee_pin(uuid,text)', c_pos),
    ('public.pos_find_customer(text)', c_cust),
    ('public.upsert_customer(text,text,text,text,text[])', c_cust),
    ('public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)', c_cust),
    ('public.get_dashboard_stats()', c_rep),
    ('public.get_hourly_sales(date)', c_rep),
    ('public.get_menu_performance(integer)', c_rep),
    ('public.get_customization_stats(integer)', c_rep),
    ('public.get_stock_value()', c_rep),
    ('public.get_stock_detail()', c_rep),
    ('public.get_menu_with_stats()', c_rep),
    ('public.get_recipe_sales_history(uuid,integer)', c_rep),
    ('public.get_categories_tree()', c_rep)
  LOOP
    IF strpos((SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure(v_fn)), '  -- 083') > 0 THEN
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(v_fn));
    v_new := regexp_replace(v_def, E'(\nBEGIN[ \t\r]*\n)', E'\\1' || replace(v_line, '\', '\\') || E'\n');
    IF v_new = v_def THEN
      RAISE EXCEPTION '083: no top-level BEGIN line found in %, nothing changed', v_fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$guard$;

-- 3) the two SQL functions, same results, check first
CREATE OR REPLACE FUNCTION public.pos_test_mode_state(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);
  RETURN COALESCE(
    (SELECT jsonb_build_object('on', true, 'until', w.ends_at, 'by', e.name)
     FROM public.pos_test_windows w LEFT JOIN public.employees e ON e.id = w.started_by
     WHERE w.shop_id = p_shop_id AND w.ended_at IS NULL AND w.ends_at > now()
     ORDER BY w.started_at DESC LIMIT 1),
    jsonb_build_object('on', false));
END
$$;

CREATE OR REPLACE FUNCTION public.pos_test_mode_stop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n int;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);
  UPDATE public.pos_test_windows SET ended_at = now()
  WHERE shop_id = p_shop_id AND ended_at IS NULL AND ends_at > now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'stopped', v_n);
END
$$;

-- 4) fixed search_path (advisor 0011), after section 2 because upsert_customer is recreated there
ALTER FUNCTION public._employees_set_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public._notif_prefs_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public._update_last_seen() SET search_path = public, pg_temp;
ALTER FUNCTION public.add_loyalty_points(uuid, numeric) SET search_path = public, pg_temp;
ALTER FUNCTION public.calculate_recipe_cost(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.cash_fmt(numeric) SET search_path = public, pg_temp;
ALTER FUNCTION public.close_shift(uuid, text, numeric, numeric, numeric) SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_inventory_cost_cascades_to_recipes() SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_purchase_updates_inventory_cost() SET search_path = public, pg_temp;
ALTER FUNCTION public.get_all_purchases(integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_budget_summary() SET search_path = public, pg_temp;
ALTER FUNCTION public.get_cash_flow_entries(date, date, text, integer, integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_cash_flow_summary(date, date) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_current_cash_balance() SET search_path = public, pg_temp;
ALTER FUNCTION public.get_daily_cashflow(integer, integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_pending_purchases() SET search_path = public, pg_temp;
ALTER FUNCTION public.is_shop_member(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.recalculate_all_recipe_costs() SET search_path = public, pg_temp;
ALTER FUNCTION public.refresh_review_aggregates() SET search_path = public, pg_temp;
ALTER FUNCTION public.set_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public.site_settings_public_keys() SET search_path = public, pg_temp;
ALTER FUNCTION public.stock_log_start() SET search_path = public, pg_temp;
ALTER FUNCTION public.submit_purchase_request(uuid, uuid, numeric, numeric, text, text, text) SET search_path = public, pg_temp;
ALTER FUNCTION public.trg_fn_large_order_telegram() SET search_path = public, pg_temp;
ALTER FUNCTION public.trg_fn_low_stock_telegram() SET search_path = public, pg_temp;
ALTER FUNCTION public.upsert_customer(text, text, text, text, text[]) SET search_path = public, pg_temp;

-- 5) rights: anon none on all 40; authenticated keeps the 34 the app or policies use; 6 unused = service_role
DO $grants$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric)',
    'public.cash_session_state(uuid)', 'public.cash_session_open(uuid,text,numeric,text)',
    'public.cash_session_count(uuid,text,numeric)', 'public.cash_session_recount(uuid,text,numeric)',
    'public.cash_session_close(uuid,text,text,text)', 'public.cash_movement_add(uuid,text,text,numeric,text,text)',
    'public.cash_movement_void(uuid,uuid,text,text)', 'public.pos_discount_approve(uuid,uuid,numeric,text)',
    'public.void_order_with_approval(uuid,uuid,text,text)', 'public.pos_test_mode_state(uuid)',
    'public.pos_test_mode_start(uuid,text)', 'public.pos_test_mode_stop(uuid)', 'public.verify_employee_pin(uuid,text)',
    'public.pos_find_customer(text)', 'public.upsert_customer(text,text,text,text,text[])',
    'public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid)',
    'public.get_dashboard_stats()', 'public.get_hourly_sales(date)', 'public.get_menu_performance(integer)',
    'public.get_customization_stats(integer)', 'public.get_stock_value()', 'public.get_stock_detail()',
    'public.get_menu_with_stats()', 'public.get_recipe_sales_history(uuid,integer)', 'public.get_categories_tree()',
    'public.get_my_role()', 'public.is_shop_member(uuid)', 'public.user_shop_ids()', 'public.user_shop_ids_by_role(text[])',
    'public._update_last_seen()', 'public.award_loyalty_points()', 'public.trg_fn_large_order_telegram()',
    'public.trg_fn_low_stock_telegram()']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', v_fn);
  END LOOP;
  FOREACH v_fn IN ARRAY ARRAY[
    'public.close_shift(uuid,text,numeric,numeric,numeric)', 'public.generate_receipt_number()',
    'public.get_daily_queue_number()', 'public.get_all_purchases(integer)', 'public.get_pending_purchases()',
    'public.get_purchase_history(uuid,integer)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_fn);
  END LOOP;
END
$grants$;

-- 6) a REVOKE can silently keep a right granted by another grantor: check the effective rights
DO $verify$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_bad
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND p.proname NOT IN ('get_queue_display', 'get_site_settings', 'get_invitation_details',
                          'clock_in', 'compute_performance_score', 'toggle_staff_active', 'verify_staff_pin',
                          'get_staff_today_status', 'get_staff_analytics', 'get_staff_performance');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '083: anon can still execute %', v_bad;
  END IF;
  SELECT string_agg(f, ', ') INTO v_bad
  FROM unnest(ARRAY['public.close_shift(uuid,text,numeric,numeric,numeric)', 'public.generate_receipt_number()',
                    'public.get_daily_queue_number()', 'public.get_all_purchases(integer)', 'public.get_pending_purchases()',
                    'public.get_purchase_history(uuid,integer)', 'public.require_shop_staff(uuid,text[])']) f
  WHERE has_function_privilege('authenticated', f, 'EXECUTE');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '083: authenticated can still execute %', v_bad;
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_bad
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('checkout_order', 'cash_session_state', 'cash_session_open', 'cash_session_count', 'cash_session_recount',
                      'cash_session_close', 'cash_movement_add', 'cash_movement_void', 'pos_discount_approve',
                      'void_order_with_approval', 'pos_test_mode_state', 'pos_test_mode_start', 'pos_test_mode_stop',
                      'verify_employee_pin', 'pos_find_customer', 'upsert_customer', 'crm_upsert_customer',
                      'get_dashboard_stats', 'get_hourly_sales', 'get_menu_performance', 'get_customization_stats',
                      'get_stock_value', 'get_stock_detail', 'get_menu_with_stats', 'get_recipe_sales_history',
                      'get_categories_tree')
    AND (NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') OR strpos(p.prosrc, 'require_') = 0);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '083: not callable by authenticated or missing the member check: %', v_bad;
  END IF;
END
$verify$;
