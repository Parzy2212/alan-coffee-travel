-- Read-only check before migration 080 (a manager handles cashiers only). Changes nothing.
-- Every "_ok" column should be true. Counts are for the report (expected: no managers, no pending invitations).
-- employees triggers (sync to staff, updated_at) are expected and not touched by 080.
SELECT
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users') = '98d495c8f9d948df8e642e12f15fe6ca'        AS shop_users_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations') = '92d433040ba5f1944bd52d37d78ecb1e' AS invitation_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employees') = '20ca89a1973b1d6f366cbdbd56c914f7'        AS employee_policies_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.accept_shop_invitation(text,uuid)'::regprocedure) = 'aa4822328e603f9ff7d78984ba84cffa' AS accept_function_ok,
  (SELECT prosecdef FROM pg_proc WHERE oid = 'public.user_shop_ids_by_role(text[])'::regprocedure)                         AS role_helper_definer_ok,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.shop_users'::regclass)
    AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.shop_invitations'::regclass)
    AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.employees'::regclass)                                     AS rls_on_ok,
  NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid IN ('public.shop_users'::regclass, 'public.shop_invitations'::regclass) AND NOT tgisinternal) AS no_triggers_ok,
  (SELECT count(*) FROM public.shop_users WHERE role = 'manager' AND active)                                               AS managers_all_shops,
  (SELECT count(*) FROM public.shop_invitations WHERE status = 'pending' AND expires_at > now())                           AS pending_invitations,
  (SELECT count(*) FROM public.employees)                                                                                   AS employees_all_shops;
