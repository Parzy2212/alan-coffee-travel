-- Read-only check before migration 088. Changes nothing. Every "_ok" column should be true.
-- Also needed, and not visible from here: the matching site version is deployed and every shop device has reloaded.
SELECT
  to_regprocedure('public.pin_guess_record(uuid,boolean,boolean)') IS NOT NULL AS after_087_ok,
  has_function_privilege('authenticated', 'public.real_shop_role_in(text[])', 'EXECUTE') AND has_function_privilege('authenticated', 'public.user_shop_ids_by_role(text[])', 'EXECUTE') AS role_questions_callable_ok,
  (SELECT count(*) = 9 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'Public Access %') AS open_file_rules_found_ok,
  (SELECT count(*) = 0 FROM public.recipes WHERE shop_id IS DISTINCT FROM '9afdd9eb-728d-4e36-8077-492c92dbef30' AND shop_id IS NOT NULL) AS all_menus_are_the_real_shop_ok;
