-- ============================================================
--  Test for migration 079 (invitations closed to the public; managers cannot touch owner rows)
--  CHANGES NOTHING: one DO block that always ends in an error
--  ("079 TEST RESULTS ..."), so everything rolls back, including the test people, shops,
--  invitations and sign-ins. Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 079" is a copy of supabase/migrations/079_invitations_and_owner_rows.sql
--  (this file is built from docs/test-079.template.sql by scripts/build-migration-test.sh).
-- ============================================================
DO $test$
DECLARE
  c_real     constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_owner    uuid := gen_random_uuid();
  c_owner2   uuid := gen_random_uuid();
  c_mgr      uuid := gen_random_uuid();
  c_cash     uuid := gen_random_uuid();
  c_inv      uuid := gen_random_uuid();
  c_unconf   uuid := gen_random_uuid();
  c_other    uuid := gen_random_uuid();
  c_new      uuid := gen_random_uuid();
  report     text := '';
  v_body     text;
  v_members  int;
  v_shop     uuid;
  v_tok_mgr  text := 'tok079mgr-' || gen_random_uuid();
  v_tok_unc  text := 'tok079unc-' || gen_random_uuid();
  v_tok_own  text := 'tok079own-' || gen_random_uuid();
  v_res      jsonb;
  v_role     text;
  v_n        int;
  v_fp_u     text;
  v_fp_i     text;
BEGIN
  SELECT count(*) INTO v_members FROM public.shop_users WHERE shop_id = c_real;
  IF v_members = 0 THEN RAISE EXCEPTION '079 TEST: the real shop has no members'; END IF;

  -- ---- body of 079 ----
  v_body := $body$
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
$body$;
  EXECUTE v_body;

  CREATE FUNCTION pg_temp.t_as(p_user uuid) RETURNS void LANGUAGE sql AS $f$
    SELECT set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true),
           set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true) $f$;
  -- throw-away sign-ins (no password, nobody can log in with them), rolled back with the rest
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_owner,  'authenticated', 'authenticated', '__079owner@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_owner2, 'authenticated', 'authenticated', '__079owner2@test.invalid', now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,    'authenticated', 'authenticated', '__079mgr@test.invalid',    now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,   'authenticated', 'authenticated', '__079cash@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_inv,    'authenticated', 'authenticated', '__079inv@test.invalid',    now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_unconf, 'authenticated', 'authenticated', '__079unc@test.invalid',    NULL,  now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_other,  'authenticated', 'authenticated', '__079other@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_new,    'authenticated', 'authenticated', '__079new@test.invalid',    now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__079-' || c_owner, '__079 shop', 'free', 'active') RETURNING id INTO v_shop;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (v_shop, c_owner,  '__079owner@test.invalid',  'owner',   true),
    (v_shop, c_owner2, '__079owner2@test.invalid', 'owner',   true),
    (v_shop, c_mgr,    '__079mgr@test.invalid',    'manager', true),
    (v_shop, c_cash,   '__079cash@test.invalid',   'cashier', true);
  INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role, token) VALUES
    (v_shop, c_owner, '__079inv@test.invalid', 'manager', v_tok_mgr),
    (v_shop, c_owner, '__079unc@test.invalid', 'manager', v_tok_unc);

  -- T1 structure
  report := report || CASE WHEN NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'shop_invitations' AND policyname = 'invitations_anon_read_by_token')
      AND (SELECT count(*) FROM pg_policies WHERE tablename = 'shop_invitations') = 3
      AND NOT has_table_privilege('anon', 'public.shop_invitations', 'SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_function_privilege('anon', 'public.accept_shop_invitation(text,uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.accept_shop_invitation(text,uuid)', 'EXECUTE')
      AND (SELECT prosecdef AND 'search_path=public, pg_temp' = ANY (proconfig) FROM pg_proc WHERE oid = 'public.accept_shop_invitation(text,uuid)'::regprocedure)
      AND (SELECT 'search_path=public, pg_temp' = ANY (proconfig) FROM pg_proc WHERE oid = 'public.get_invitation_details(text)'::regprocedure)
      AND has_function_privilege('anon', 'public.get_invitation_details(text)', 'EXECUTE')
    THEN E'\nPASS T1 anon read policy gone, anon has no table rights, accept for signed-in only, search_path pinned'
    ELSE E'\nFAIL T1 policies / privileges' END;

  -- T2 anon: cannot read or add invitations, cannot accept
  PERFORM pg_temp.t_as(NULL);
  v_n := 0;
  BEGIN SET LOCAL ROLE anon; PERFORM 1 FROM public.shop_invitations; EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE anon; INSERT INTO public.shop_invitations (shop_id, email, role) VALUES (v_shop, '__079x@test.invalid', 'manager'); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE anon; v_res := public.accept_shop_invitation(v_tok_mgr, c_inv); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 3 AND (SELECT status FROM public.shop_invitations WHERE token = v_tok_mgr) = 'pending'
    THEN E'\nPASS T2 anon: read, insert, accept all refused' ELSE E'\nFAIL T2 only ' || v_n || ' of 3 refused' END;

  -- T3 the invite page still loads one invitation by its token without signing in
  BEGIN
    SET LOCAL ROLE anon; v_res := public.get_invitation_details(v_tok_mgr); RESET ROLE;
    report := report || CASE WHEN (v_res->>'found')::boolean AND v_res->>'shop_name' = '__079 shop' AND v_res->>'role' = 'manager'
      THEN E'\nPASS T3 invite page: details for one token still load for a visitor' ELSE E'\nFAIL T3 details ' || v_res::text END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T3 ' || SQLERRM;
  END;

  -- T4 a signed-in account outside the shop sees no invitations (real shop and test shop)
  PERFORM pg_temp.t_as(c_other);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.shop_invitations;
  RESET ROLE;
  report := report || CASE WHEN v_n = 0 THEN E'\nPASS T4 outsider sees 0 invitations' ELSE E'\nFAIL T4 outsider sees ' || v_n END;

  -- T5 outsider accepts someone else's invite: with own id, and passing the invited person's id
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok_mgr, c_other);
  RESET ROLE;
  v_n := CASE WHEN v_res->>'error' = 'Email mismatch' THEN 1 ELSE 0 END;
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok_mgr, c_inv);
  RESET ROLE;
  v_n := v_n + CASE WHEN v_res->>'error' = 'Email mismatch' THEN 1 ELSE 0 END;
  report := report || CASE WHEN v_n = 2 AND NOT EXISTS (SELECT 1 FROM public.shop_users WHERE shop_id = v_shop AND user_id IN (c_other, c_inv))
      AND (SELECT status FROM public.shop_invitations WHERE token = v_tok_mgr) = 'pending'
    THEN E'\nPASS T5 other email / someone else''s id: refused, no member added' ELSE E'\nFAIL T5 ' || v_res::text END;

  -- T6 right email but not confirmed
  PERFORM pg_temp.t_as(c_unconf);
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok_unc, c_unconf);
  RESET ROLE;
  report := report || CASE WHEN v_res->>'error' = 'Email not confirmed' AND NOT EXISTS (SELECT 1 FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_unconf)
    THEN E'\nPASS T6 unconfirmed email refused' ELSE E'\nFAIL T6 ' || v_res::text END;

  -- T7 the invited, confirmed account accepts (p_user_id of someone else is ignored) and becomes manager; token is single-use
  PERFORM pg_temp.t_as(c_inv);
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok_mgr, c_other);
  RESET ROLE;
  SELECT role INTO v_role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_inv AND active;
  SET LOCAL ROLE authenticated;
  report := report || CASE WHEN (v_res->>'success')::boolean AND v_role = 'manager'
      AND (public.accept_shop_invitation(v_tok_mgr, c_inv))->>'error' = 'Invitation not found or expired'
    THEN E'\nPASS T7 invited account accepts, gets role manager; second use refused' ELSE E'\nFAIL T7 ' || v_res::text || ' role ' || COALESCE(v_role, '-') END;
  RESET ROLE;

  -- T8 manager: cannot make itself or a cashier owner, cannot add an owner
  PERFORM pg_temp.t_as(c_mgr);
  v_n := 0;
  BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_users SET role = 'owner' WHERE shop_id = v_shop AND user_id = c_mgr; EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_users SET role = 'owner' WHERE shop_id = v_shop AND user_id = c_cash; EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__079new@test.invalid', 'owner', true); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 3 AND (SELECT count(*) FROM public.shop_users WHERE shop_id = v_shop AND role = 'owner') = 2
      AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_mgr) = 'manager'
    THEN E'\nPASS T8 manager: self to owner, cashier to owner, insert owner all refused' ELSE E'\nFAIL T8 only ' || v_n || ' of 3 refused' END;

  -- T9 manager: cannot demote, switch off or delete an owner (rows are invisible to its update/delete)
  SET LOCAL ROLE authenticated;
  UPDATE public.shop_users SET role = 'cashier' WHERE shop_id = v_shop AND user_id = c_owner;
  UPDATE public.shop_users SET active = false WHERE shop_id = v_shop AND user_id = c_owner2;
  DELETE FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner2;
  RESET ROLE;
  report := report || CASE WHEN (SELECT count(*) FROM public.shop_users WHERE shop_id = v_shop AND role = 'owner' AND active) = 2
    THEN E'\nPASS T9 manager: demote, switch off, delete an owner all had no effect' ELSE E'\nFAIL T9 owner rows changed' END;

  -- T10 manager still runs the team: adds a cashier, changes a cashier to viewer, edits its own profile,
  --     sees and creates invitations (team page, invite modal)
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__079new@test.invalid', 'cashier', true);
    UPDATE public.shop_users SET role = 'viewer' WHERE shop_id = v_shop AND user_id = c_cash;
    UPDATE public.shop_users SET display_name = '__079 mgr' WHERE user_id = c_mgr;
    INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_mgr, '__079later@test.invalid', 'cashier');
    SELECT count(*) INTO v_n FROM public.shop_invitations WHERE shop_id = v_shop;
    RESET ROLE;
    report := report || CASE WHEN (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_new) = 'cashier'
        AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_cash) = 'viewer'
        AND (SELECT display_name FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_mgr) = '__079 mgr'
        AND v_n = 3
      THEN E'\nPASS T10 manager adds/edits a cashier, edits own profile, sees and sends invitations' ELSE E'\nFAIL T10 manager team work (invitations seen ' || v_n || ')' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T10 ' || SQLERRM;
  END;

  -- T11 an invitation (sent by the manager) cannot change an owner's row when the owner accepts it
  PERFORM pg_temp.t_as(NULL);
  INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role, token) VALUES (v_shop, c_mgr, '__079owner2@test.invalid', 'cashier', v_tok_own);
  PERFORM pg_temp.t_as(c_owner2);
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok_own, c_owner2);
  RESET ROLE;
  report := report || CASE WHEN v_res->>'error' = 'Already an owner of this shop'
      AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner2) = 'owner'
    THEN E'\nPASS T11 accepting an invitation never demotes an owner' ELSE E'\nFAIL T11 ' || v_res::text END;

  -- T12 owner: promotes the manager to owner, demotes and removes the other owner
  PERFORM pg_temp.t_as(c_owner);
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.shop_users SET role = 'owner' WHERE shop_id = v_shop AND user_id = c_mgr;
    UPDATE public.shop_users SET role = 'manager' WHERE shop_id = v_shop AND user_id = c_owner2;
    UPDATE public.shop_users SET role = 'owner' WHERE shop_id = v_shop AND user_id = c_owner2;
    DELETE FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner2;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_other, '__079other@test.invalid', 'owner', true);
    RESET ROLE;
    report := report || CASE WHEN (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_mgr) = 'owner'
        AND NOT EXISTS (SELECT 1 FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner2)
        AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_other) = 'owner'
      THEN E'\nPASS T12 owner promotes manager, demotes/deletes another owner, adds an owner' ELSE E'\nFAIL T12 owner control' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T12 ' || SQLERRM;
  END;

  -- T13 the onboarding wizard run again by the owner (same upsert as app/onboarding) still works
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, accepted_at, active) VALUES (v_shop, c_owner, '__079owner@test.invalid', 'owner', now(), true)
      ON CONFLICT (shop_id, email) DO UPDATE SET user_id = EXCLUDED.user_id, role = EXCLUDED.role, accepted_at = EXCLUDED.accepted_at, active = EXCLUDED.active;
    RESET ROLE;
    report := report || CASE WHEN (SELECT count(*) FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner AND role = 'owner' AND accepted_at IS NOT NULL) = 1
      THEN E'\nPASS T13 onboarding upsert again as owner: works, one row' ELSE E'\nFAIL T13 rows' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T13 ' || SQLERRM;
  END;

  -- T13b manager (c_inv) cannot upsert onto an owner row; it can switch itself off (DangerZone);
  --      the owner edits its own profile (ProfileSection)
  PERFORM pg_temp.t_as(c_inv);
  v_n := 0;
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_inv, '__079owner@test.invalid', 'cashier', true)
      ON CONFLICT (shop_id, email) DO UPDATE SET user_id = EXCLUDED.user_id, role = EXCLUDED.role;
  EXCEPTION WHEN insufficient_privilege THEN v_n := 1;
  END;
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.shop_users SET active = false WHERE user_id = c_inv;
    RESET ROLE;
    PERFORM pg_temp.t_as(c_owner);
    SET LOCAL ROLE authenticated;
    UPDATE public.shop_users SET display_name = '__079 owner' WHERE user_id = c_owner;
    RESET ROLE;
    report := report || CASE WHEN v_n = 1
        AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner) = 'owner'
        AND (SELECT NOT active FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_inv)
        AND (SELECT display_name FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_owner) = '__079 owner'
      THEN E'\nPASS T13b manager upsert onto owner row refused; manager switches itself off; owner edits own profile'
      ELSE E'\nFAIL T13b upsert refused=' || v_n END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T13b ' || SQLERRM;
  END;

  -- T14 running the migration again: no error, same policies
  PERFORM pg_temp.t_as(NULL);
  BEGIN
    EXECUTE v_body;
    SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
      INTO v_fp_u FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users';
    SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
      INTO v_fp_i FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations';
    report := report || CASE WHEN v_fp_u = '98d495c8f9d948df8e642e12f15fe6ca' AND v_fp_i = '92d433040ba5f1944bd52d37d78ecb1e'
      THEN E'\nPASS T14 second run changes nothing (new fingerprints)' ELSE E'\nFAIL T14 fingerprints ' || v_fp_u || ' / ' || v_fp_i END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T14 second run: ' || SQLERRM;
  END;

  -- T15 the gates: an unexpected policy on either table stops the migration before any change
  v_n := 0;
  CREATE POLICY __079_extra ON public.shop_invitations FOR SELECT TO authenticated USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '079: shop_invitations policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __079_extra ON public.shop_invitations;
  CREATE POLICY __079_extra ON public.shop_users FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '079: shop_users policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN v_n = 2 AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'shop_users' AND policyname = '__079_extra')
    THEN E'\nPASS T15 an unexpected policy on either table stops the migration' ELSE E'\nFAIL T15 gate refused ' || v_n || ' of 2' END;

  -- T16 the real shop's members were not touched
  report := report || CASE WHEN (SELECT count(*) FROM public.shop_users WHERE shop_id = c_real) = v_members
    THEN E'\nPASS T16 real shop members unchanged' ELSE E'\nFAIL T16 real shop members changed' END;

  RAISE EXCEPTION '079 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
