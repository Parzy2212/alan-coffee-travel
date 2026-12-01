-- ============================================================
--  080 — a manager invites, sees invitations of, adds, edits and removes cashiers only
--
--  Owner decision 2026-12-01 ("1ก"): managers open the team page (view) and the employees /
--  PIN page; they invite cashiers only and cannot touch owner rows.
--  Live on production after 079 (fingerprints checked 2026-12-01, same as the local copy):
--    * shop_invitations: insert / read / update for any active owner OR manager, any role
--      (role CHECK only blocks 'owner') -> a manager could invite another manager or viewer,
--      or edit a pending invitation's role to 'manager'
--    * shop_users: a manager could insert a 'manager' row, promote a cashier to manager, and
--      switch off / delete other managers (079 only protected owner rows)
--  After 080:
--    * owners: unchanged (all roles, all rows)
--    * managers: shop_invitations rows with role 'cashier' only (read, insert, update);
--      shop_users: insert / delete cashier rows only; update cashier rows, or their own row
--      while it stays 'manager' (profile page saves display name etc. on the own row; cashier and
--      viewer accounts still have no update policy on their own row, as before 080)
--    * accept_shop_invitation (SECURITY DEFINER) is not affected
-- ============================================================

-- 0) policies must be the ones live after 079 (or after 080, so a second run is harmless), or nothing changes
DO $chk$
DECLARE
  v_users text;
  v_inv   text;
BEGIN
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_users FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users';
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_inv FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations';
  IF v_users IS DISTINCT FROM '98d495c8f9d948df8e642e12f15fe6ca'
     AND v_users IS DISTINCT FROM 'd65457276eb7bc407fedabdb21c95065' THEN
    RAISE EXCEPTION '080: shop_users policies are not the expected ones, nothing changed (fingerprint %)', v_users;
  END IF;
  IF v_inv IS DISTINCT FROM '92d433040ba5f1944bd52d37d78ecb1e'
     AND v_inv IS DISTINCT FROM '38c755bad7a1df2a39dc6520dce55eb0' THEN
    RAISE EXCEPTION '080: shop_invitations policies are not the expected ones, nothing changed (fingerprint %)', v_inv;
  END IF;
END
$chk$;

-- 1) shop_invitations
DROP POLICY IF EXISTS invitations_shop_owner_insert ON public.shop_invitations;
CREATE POLICY invitations_shop_owner_insert ON public.shop_invitations FOR INSERT TO authenticated
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

DROP POLICY IF EXISTS invitations_shop_owner_read ON public.shop_invitations;
CREATE POLICY invitations_shop_owner_read ON public.shop_invitations FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
         OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

DROP POLICY IF EXISTS invitations_shop_owner_update ON public.shop_invitations;
CREATE POLICY invitations_shop_owner_update ON public.shop_invitations FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
         OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))))
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

-- 2) shop_users (owners keep shop_users_update_owner, unchanged)
DROP POLICY IF EXISTS shop_users_insert_owner ON public.shop_users;
CREATE POLICY shop_users_insert_owner ON public.shop_users FOR INSERT TO authenticated
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

DROP POLICY IF EXISTS shop_users_manager_update ON public.shop_users;
CREATE POLICY shop_users_manager_update ON public.shop_users FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))
         AND (role = 'cashier' OR user_id = auth.uid()))
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))
              AND ((role = 'cashier' AND user_id IS DISTINCT FROM auth.uid())
                   OR (user_id = auth.uid() AND role = 'manager')));

DROP POLICY IF EXISTS shop_users_owner_delete ON public.shop_users;
CREATE POLICY shop_users_owner_delete ON public.shop_users FOR DELETE TO authenticated
  USING (user_id <> auth.uid()
         AND (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager'])))));
