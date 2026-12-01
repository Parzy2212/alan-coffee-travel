-- ============================================================
--  080 — a manager invites, sees invitations of, adds, edits and removes cashiers only
--
--  Owner decisions 2026-12-01: managers open the team page (view) and the employees / PIN page;
--  they invite cashiers only and cannot touch owner rows ("1ก"); on the employees (POS) page they
--  create / edit / re-PIN / delete cashier employees only, never a manager employee such as
--  "Owner"; accepting an invitation never lowers a member's existing role (both "ก").
--  Live on production after 079 (fingerprints checked 2026-12-01, same as the local copy):
--    * shop_invitations: insert / read / update for any active owner OR manager, any role
--      (role CHECK only blocks 'owner') -> a manager could invite another manager or viewer,
--      or edit a pending invitation's role to 'manager'
--    * shop_users: a manager could insert a 'manager' row, promote a cashier to manager, and
--      switch off / delete other managers (079 only protected owner rows)
--    * employees (077): any owner or manager could write any employee, incl. role 'manager'
--      (a manager PIN approves voids and discounts) and the owner's own POS employee
--    * accept_shop_invitation (079): ON CONFLICT set the invitation's role, so a cashier
--      invitation sent to a manager's email turned that manager into a cashier on accept
--  After 080:
--    * owners: unchanged (all roles, all rows)
--    * managers: shop_invitations rows with role 'cashier' only (read, insert, update);
--      shop_users: insert / delete cashier rows only; update cashier rows, or their own row
--      while it stays 'manager' (profile page saves display name etc. on the own row; cashier and
--      viewer accounts still have no update policy on their own row, as before 080)
--    * employees: owners any row; managers only rows with role 'cashier' (insert, update incl.
--      PIN, delete) and cannot change a row to 'manager'. Reading is unchanged (all members)
--    * accept_shop_invitation: if the account is already a manager of the shop and the invitation
--      is for a lower role, it returns 'Already a member with a higher role' and changes nothing (a switched-off manager is not switched back on); otherwise as in 079
-- ============================================================

-- 0) policies must be the ones live after 079 (or after 080, so a second run is harmless), or nothing changes
DO $chk$
DECLARE
  v_users text;
  v_inv   text;
  v_emp   text;
  v_acc   text;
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
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_emp FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employees';
  IF v_emp IS DISTINCT FROM '20ca89a1973b1d6f366cbdbd56c914f7'
     AND v_emp IS DISTINCT FROM '5a567702d2b07ed554ec558bde3cf7a7' THEN
    RAISE EXCEPTION '080: employees policies are not the expected ones, nothing changed (fingerprint %)', v_emp;
  END IF;
  SELECT md5(prosrc) INTO v_acc FROM pg_proc WHERE oid = 'public.accept_shop_invitation(text,uuid)'::regprocedure;
  IF v_acc IS DISTINCT FROM 'aa4822328e603f9ff7d78984ba84cffa'
     AND v_acc IS DISTINCT FROM '7e78006a3f055cdc95b2a8c08cb41c55' THEN
    RAISE EXCEPTION '080: accept_shop_invitation is not the expected one, nothing changed (body md5 %)', v_acc;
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

-- 3) employees (POS staff and PINs)
DROP POLICY IF EXISTS employees_manager_insert ON public.employees;
CREATE POLICY employees_manager_insert ON public.employees FOR INSERT TO authenticated
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

DROP POLICY IF EXISTS employees_manager_update ON public.employees;
CREATE POLICY employees_manager_update ON public.employees FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
         OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))))
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
              OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

DROP POLICY IF EXISTS employees_manager_delete ON public.employees;
CREATE POLICY employees_manager_delete ON public.employees FOR DELETE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
         OR (role = 'cashier' AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']))));

-- 4) accept: never lowers an existing member's role (rest as in 079)
CREATE OR REPLACE FUNCTION public.accept_shop_invitation(p_token text, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_inv       public.shop_invitations%ROWTYPE;
  v_email     text;
  v_confirmed timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not signed in');
  END IF;

  SELECT * INTO v_inv FROM public.shop_invitations
  WHERE token = p_token AND status = 'pending' AND expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation not found or expired');
  END IF;

  SELECT email, email_confirmed_at INTO v_email, v_confirmed FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL OR lower(v_email) <> lower(v_inv.email) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Email mismatch');
  END IF;
  IF v_confirmed IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Email not confirmed');
  END IF;

  IF EXISTS (SELECT 1 FROM public.shop_users
             WHERE shop_id = v_inv.shop_id AND role = 'owner' AND (user_id = v_uid OR lower(email) = lower(v_email))) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Already an owner of this shop');
  END IF;

  IF EXISTS (SELECT 1 FROM public.shop_users
             WHERE shop_id = v_inv.shop_id AND (user_id = v_uid OR lower(email) = lower(v_email))
               AND role = 'manager' AND v_inv.role <> 'manager') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Already a member with a higher role');
  END IF;

  INSERT INTO public.shop_users (shop_id, user_id, email, role, active, accepted_at)
  VALUES (v_inv.shop_id, v_uid, v_email, v_inv.role, true, now())
  ON CONFLICT (shop_id, email) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        role = EXCLUDED.role,
        active = true,
        accepted_at = now();

  UPDATE public.shop_invitations SET status = 'accepted', accepted_at = now() WHERE id = v_inv.id;

  RETURN jsonb_build_object('success', true, 'shop_id', v_inv.shop_id);
END;
$$;
REVOKE ALL ON FUNCTION public.accept_shop_invitation(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_shop_invitation(text, uuid) TO authenticated;
