-- Read-only check before migration 086. Changes nothing. Every "_ok" column should be true.
SELECT
  (SELECT bool_and((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(f)) IS NOT DISTINCT FROM m)
     FROM (VALUES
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
          ) v(f, m))                                                                                         AS bodies_ok,
  to_regprocedure('public.sales_summary(date,date)') IS NULL                                                 AS not_there_yet_ok,
  to_regprocedure('public.require_real_shop_role(text[])') IS NOT NULL                                       AS role_check_there_ok,
  has_function_privilege('authenticated', 'public.real_shop_role_in(text[])', 'EXECUTE')                     AS role_question_callable_ok,
  (SELECT count(*) = 0 FROM public.orders WHERE status = 'paid' AND total_lak IS DISTINCT FROM subtotal_lak - discount_amount) AS bill_sums_ok,
  (SELECT count(*) FROM public.orders WHERE status = 'paid' AND NOT is_test)                                 AS real_paid_bills;
