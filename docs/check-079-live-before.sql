-- Read-only check before migration 079 (invitations closed to the public; managers cannot touch owner rows). Changes nothing.
-- Every "_ok" column should be true. anon_*_now = true means the hole is still open (expected before 079).
-- unconfirmed_accounts = 0 hints that sign-ups are auto-confirmed (then the email check in 079 adds nothing).
-- Second query: pending invitations per shop (expected none on the real shop today).
SELECT
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users') = 'a1b5afc6c62461df405e5262ce710df9'        AS shop_users_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations') = '23795ec65e7c4f7023a7dfed5341d737' AS invitation_policies_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.accept_shop_invitation(text,uuid)'::regprocedure) = 'bdf60777a2ba89dd0a3bd4e67e571782' AS accept_body_ok,
  to_regprocedure('public.get_invitation_details(text)') IS NOT NULL                                                       AS details_fn_ok,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.shop_invitations'::regclass)                                    AS invitations_rls_on,
  NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid IN ('public.shop_users'::regclass, 'public.shop_invitations'::regclass) AND NOT tgisinternal) AS no_triggers_ok,
  has_table_privilege('anon', 'public.shop_invitations', 'SELECT')                                                         AS anon_reads_invitations_now,
  has_function_privilege('anon', 'public.accept_shop_invitation(text,uuid)', 'EXECUTE')                                    AS anon_accepts_now,
  (SELECT count(*) FROM public.shop_users WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30' AND role = 'owner' AND active) AS real_shop_owners,
  (SELECT count(*) FROM public.shop_users WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30' AND role = 'manager' AND active) AS real_shop_managers,
  (SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NULL)                                                       AS unconfirmed_accounts;

SELECT shop_id, count(*) AS pending_invitations, min(expires_at) AS first_expiry
FROM public.shop_invitations WHERE status = 'pending' AND expires_at > now()
GROUP BY shop_id ORDER BY 2 DESC;
