-- Rollback of 083 — EMERGENCY ONLY (e.g. 083 ran but the web code that signs in could not be deployed).
-- Puts back exactly what was there before 083, INCLUDING the holes 083 closed:
--   * removes the one line 083 added to 24 function bodies (the rest of each body is untouched)
--   * puts back the original pos_test_mode_state / pos_test_mode_stop (no check)
--   * gives back EXECUTE to the same roles as before 083 (anon, and PUBLIC where it had it)
--   * drops public.require_shop_staff
-- Kept on purpose: "search_path = public, pg_temp" on 26 functions (harmless to the old web code).
-- One statement block: it either does everything or nothing. Safe to run twice (the 2nd run changes nothing).
DO $rb$
DECLARE
  v_oid oid;
  v_def text;
  v_new text;
  v_bad text;
BEGIN
  IF to_regprocedure('public.require_shop_staff(uuid,text[])') IS NULL
     AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%  -- 083%') THEN
    RAISE NOTICE 'rollback-083: 083 is not applied, nothing to do';
    RETURN;
  END IF;

  FOR v_oid IN SELECT oid FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%  -- 083%'
                 AND proname NOT IN ('pos_test_mode_state', 'pos_test_mode_stop') LOOP
    v_def := pg_get_functiondef(v_oid);
    v_new := regexp_replace(v_def, E'\n  PERFORM public\\.require_[a-z_]+\\([^\n]*\\);  -- 083\n', E'\n');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'rollback-083: could not find the 083 line in %', v_oid::regprocedure;
    END IF;
    EXECUTE v_new;
  END LOOP;

  CREATE OR REPLACE FUNCTION public.pos_test_mode_state(p_shop_id uuid)
   RETURNS jsonb
   LANGUAGE sql
   STABLE SECURITY DEFINER
   SET search_path TO 'public', 'pg_temp'
  AS $function$
  SELECT COALESCE(
    (SELECT jsonb_build_object('on', true, 'until', w.ends_at, 'by', e.name)
     FROM public.pos_test_windows w LEFT JOIN public.employees e ON e.id = w.started_by
     WHERE w.shop_id = p_shop_id AND w.ended_at IS NULL AND w.ends_at > now()
     ORDER BY w.started_at DESC LIMIT 1),
    jsonb_build_object('on', false))
$function$;

  CREATE OR REPLACE FUNCTION public.pos_test_mode_stop(p_shop_id uuid)
   RETURNS jsonb
   LANGUAGE sql
   SECURITY DEFINER
   SET search_path TO 'public', 'pg_temp'
  AS $function$
  WITH u AS (
    UPDATE public.pos_test_windows SET ended_at = now()
    WHERE shop_id = p_shop_id AND ended_at IS NULL AND ends_at > now()
    RETURNING 1
  )
  SELECT jsonb_build_object('ok', true, 'stopped', (SELECT count(*) FROM u))
$function$;

  -- rights as they were before 083 (checked on the live database 2026-12-09)
  GRANT EXECUTE ON FUNCTION
    public._update_last_seen(), public.award_loyalty_points(), public.close_shift(uuid,text,numeric,numeric,numeric),
    public.crm_upsert_customer(text,text,text,date,text,text[],text,uuid), public.generate_receipt_number(),
    public.get_all_purchases(integer), public.get_categories_tree(), public.get_customization_stats(integer),
    public.get_daily_queue_number(), public.get_dashboard_stats(), public.get_hourly_sales(date),
    public.get_menu_performance(integer), public.get_menu_with_stats(), public.get_my_role(), public.get_pending_purchases(),
    public.get_purchase_history(uuid,integer), public.get_recipe_sales_history(uuid,integer), public.get_stock_detail(),
    public.get_stock_value(), public.is_shop_member(uuid), public.trg_fn_large_order_telegram(), public.trg_fn_low_stock_telegram(),
    public.upsert_customer(text,text,text,text,text[]), public.user_shop_ids(), public.user_shop_ids_by_role(text[]),
    public.verify_employee_pin(uuid,text)
  TO PUBLIC, anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION
    public.checkout_order(uuid,uuid,uuid,jsonb,uuid,text,numeric,numeric,text,text,text,text,boolean,numeric,timestamp with time zone,integer,numeric,numeric),
    public.cash_session_state(uuid), public.cash_session_open(uuid,text,numeric,text), public.cash_session_count(uuid,text,numeric),
    public.cash_session_recount(uuid,text,numeric), public.cash_session_close(uuid,text,text,text),
    public.cash_movement_add(uuid,text,text,numeric,text,text), public.cash_movement_void(uuid,uuid,text,text),
    public.pos_discount_approve(uuid,uuid,numeric,text), public.void_order_with_approval(uuid,uuid,text,text),
    public.pos_test_mode_state(uuid), public.pos_test_mode_start(uuid,text), public.pos_test_mode_stop(uuid),
    public.pos_find_customer(text)
  TO anon, authenticated, service_role;

  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%require_shop_staff%'
               AND proname <> 'require_shop_staff') THEN
    RAISE EXCEPTION 'rollback-083: a function still calls require_shop_staff';
  END IF;
  DROP FUNCTION IF EXISTS public.require_shop_staff(uuid, text[]);

  -- every body is back to the one 083 was built on
  SELECT string_agg(f, ', ') INTO v_bad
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
    ('public.pos_test_mode_state(uuid)', '2b74722001e552fac5f11ddc044878fe'), ('public.pos_test_mode_stop(uuid)', 'e790d9c717621081a6022a5fd2fcc767')) v(f, m)
  WHERE (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(f)) IS DISTINCT FROM m
     OR NOT has_function_privilege('anon', f, 'EXECUTE');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'rollback-083: not back to the state before 083: %', v_bad;
  END IF;
END
$rb$;
