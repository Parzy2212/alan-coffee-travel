-- ============================================================
--  079 — shop invitations closed to the public; managers cannot touch owner rows (shop_users)
--
--  Live on production (checked 2026-11-26 against the 2026-11-13 backup):
--    * shop_invitations: GRANT ALL to anon + policy invitations_anon_read_by_token (USING true) =
--      anyone could list every invitation (email, role, token)
--    * accept_shop_invitation(p_token, p_user_id) trusted the caller's p_user_id, was executable by
--      anon, had no search_path. Read a pending manager invite, sign up with that email, accept
--      = manager of the shop; or accept for someone else's account
--    * shop_users_manager_update had no WITH CHECK and insert_owner / owner_delete did not look at
--      the row's role, so a manager could make itself owner, add owners, demote or delete owners
--  After 079:
--    * anon has no access to shop_invitations; owner/manager policies unchanged (team page,
--      invite modal). The accept/login/signup pages keep reading ONE invitation by its token
--      through get_invitation_details (unchanged, only search_path pinned)
--    * accept_shop_invitation acts for auth.uid() only and needs a confirmed email. p_user_id
--      stays in the signature and is ignored, so the deployed client keeps working unchanged.
--      An owner's own row is never changed by accepting an invitation
--    * a non-owner (manager) cannot insert, edit (incl. switching off) or delete owner rows, and
--      cannot write role 'owner'; owners keep full control through shop_users_update_owner and
--      the owner branches below. user_shop_ids_by_role is SECURITY DEFINER (no 42P17 recursion)
-- ============================================================

-- 0) policies must be exactly the ones checked on production 2026-11-26, or 079's own
DO $chk$
DECLARE
  v_users text;
  v_inv   text;
BEGIN
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_users FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users';
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_inv FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations';
  IF v_users IS DISTINCT FROM 'a1b5afc6c62461df405e5262ce710df9'
     AND v_users IS DISTINCT FROM '98d495c8f9d948df8e642e12f15fe6ca' THEN
    RAISE EXCEPTION '079: shop_users policies are not the expected ones, nothing changed (fingerprint %)', v_users;
  END IF;
  IF v_inv IS DISTINCT FROM '23795ec65e7c4f7023a7dfed5341d737'
     AND v_inv IS DISTINCT FROM '92d433040ba5f1944bd52d37d78ecb1e' THEN
    RAISE EXCEPTION '079: shop_invitations policies are not the expected ones, nothing changed (fingerprint %)', v_inv;
  END IF;
END
$chk$;

-- 1) invitations: nothing for anon
REVOKE ALL ON TABLE public.shop_invitations FROM anon, PUBLIC;
DROP POLICY IF EXISTS invitations_anon_read_by_token ON public.shop_invitations;

ALTER FUNCTION public.get_invitation_details(text) SET search_path = public, pg_temp;

-- 2) accept: only for the signed-in account, confirmed email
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

-- 3) shop_users: owner rows and role 'owner' are for owners only
DROP POLICY IF EXISTS shop_users_insert_owner ON public.shop_users;
CREATE POLICY shop_users_insert_owner ON public.shop_users FOR INSERT TO authenticated
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager']))
              AND (role <> 'owner' OR shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))));

DROP POLICY IF EXISTS shop_users_manager_update ON public.shop_users;
CREATE POLICY shop_users_manager_update ON public.shop_users FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager'])) AND role <> 'owner')
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager'])) AND role <> 'owner');

DROP POLICY IF EXISTS shop_users_owner_delete ON public.shop_users;
CREATE POLICY shop_users_owner_delete ON public.shop_users FOR DELETE TO authenticated
  USING (user_id <> auth.uid()
         AND shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager']))
         AND (role <> 'owner' OR shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))));
