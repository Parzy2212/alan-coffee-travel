-- ============================================================
--  Test for migration 080 (a manager handles cashiers only)
--  CHANGES NOTHING: one DO block that always ends in an error
--  ("080 TEST RESULTS ..."), so everything rolls back, including the test people, shop,
--  invitations and sign-ins. Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 080" is a copy of supabase/migrations/080_managers_cashiers_only.sql
--  (this file is built from docs/test-080.template.sql by scripts/build-migration-test.sh).
-- ============================================================
DO $test$
DECLARE
  c_real     constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_owner    uuid := gen_random_uuid();
  c_mgr      uuid := gen_random_uuid();
  c_mgr2     uuid := gen_random_uuid();
  c_cash     uuid := gen_random_uuid();
  c_view     uuid := gen_random_uuid();
  c_new      uuid := gen_random_uuid();
  c_inv      uuid := gen_random_uuid();
  report     text := '';
  v_body     text;
  v_members  int;
  v_invs     int;
  v_shop     uuid;
  v_shop2    uuid;
  v_tok      text := 'tok080-' || gen_random_uuid();
  v_res      jsonb;
  v_n        int;
  v_fp_u     text;
  v_fp_i     text;
BEGIN
  SELECT count(*) INTO v_members FROM public.shop_users WHERE shop_id = c_real;
  SELECT count(*) INTO v_invs FROM public.shop_invitations WHERE shop_id = c_real;
  IF v_members = 0 THEN RAISE EXCEPTION '080 TEST: the real shop has no members'; END IF;

  -- ---- body of 080 ----
  v_body := $body$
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
$body$;
  EXECUTE v_body;

  CREATE FUNCTION pg_temp.t_as(p_user uuid) RETURNS void LANGUAGE sql AS $f$
    SELECT set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true),
           set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true) $f$;
  -- throw-away sign-ins (no password, nobody can log in with them), rolled back with the rest
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_owner, 'authenticated', 'authenticated', '__080owner@test.invalid', now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,   'authenticated', 'authenticated', '__080mgr@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr2,  'authenticated', 'authenticated', '__080mgr2@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,  'authenticated', 'authenticated', '__080cash@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_view,  'authenticated', 'authenticated', '__080view@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_new,   'authenticated', 'authenticated', '__080new@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_inv,   'authenticated', 'authenticated', '__080inv@test.invalid',   now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__080-' || c_owner, '__080 shop', 'free', 'active') RETURNING id INTO v_shop;
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__080b-' || c_owner, '__080 other shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (v_shop,  c_owner, '__080owner@test.invalid', 'owner',   true),
    (v_shop,  c_mgr,   '__080mgr@test.invalid',   'manager', true),
    (v_shop,  c_mgr2,  '__080mgr2@test.invalid',  'manager', true),
    (v_shop,  c_cash,  '__080cash@test.invalid',  'cashier', true),
    (v_shop,  c_view,  '__080view@test.invalid',  'viewer',  true),
    (v_shop2, c_owner, '__080owner@test.invalid', 'owner',   true);
  INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES
    (v_shop, c_owner, '__080i-mgr@test.invalid',  'manager'),
    (v_shop, c_owner, '__080i-view@test.invalid', 'viewer'),
    (v_shop, c_owner, '__080i-cash@test.invalid', 'cashier'),
    (v_shop2, c_owner, '__080i-other@test.invalid', 'cashier');

  -- T1 structure: same policy names and count as before
  report := report || CASE WHEN (SELECT count(*) FROM pg_policies WHERE tablename = 'shop_invitations') = 3
      AND (SELECT count(*) FROM pg_policies WHERE tablename = 'shop_users') = 7
      AND NOT has_table_privilege('anon', 'public.shop_invitations', 'SELECT,INSERT,UPDATE,DELETE')
    THEN E'\nPASS T1 3 invitation policies, 7 shop_users policies, anon still has no invitation rights'
    ELSE E'\nFAIL T1 policy count / anon rights' END;

  -- T2 manager sees only cashier invitations of its own shop
  PERFORM pg_temp.t_as(c_mgr);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.shop_invitations;
  RESET ROLE;
  report := report || CASE WHEN v_n = 1 THEN E'\nPASS T2 manager sees 1 invitation (the cashier one of its shop)' ELSE E'\nFAIL T2 manager sees ' || v_n END;

  -- T3 manager cannot invite a manager or a viewer, can invite a cashier
  v_n := 0;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_mgr, '__080x1@test.invalid', 'manager'); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_mgr, '__080x2@test.invalid', 'viewer'); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role, token) VALUES (v_shop, c_mgr, '__080inv@test.invalid', 'cashier', v_tok);
    RESET ROLE;
    report := report || CASE WHEN v_n = 2 THEN E'\nPASS T3 manager: invite manager / viewer refused, invite cashier works' ELSE E'\nFAIL T3 only ' || v_n || ' of 2 refused' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T3 cashier invite: ' || SQLERRM;
  END;

  -- T4 manager cannot turn a cashier invitation into a manager one, and cannot touch the manager invitation
  BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_invitations SET role = 'manager' WHERE token = v_tok; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  UPDATE public.shop_invitations SET status = 'revoked' WHERE shop_id = v_shop AND role = 'manager';
  RESET ROLE;
  report := report || CASE WHEN (SELECT role FROM public.shop_invitations WHERE token = v_tok) = 'cashier'
      AND (SELECT status FROM public.shop_invitations WHERE shop_id = v_shop AND role = 'manager') = 'pending'
    THEN E'\nPASS T4 manager: cashier invite cannot become manager; manager invite untouched' ELSE E'\nFAIL T4 invitation changed' END;

  -- T5 manager revokes / renews its cashier invitation (team page buttons)
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.shop_invitations SET expires_at = now() + interval '7 days' WHERE email = '__080i-cash@test.invalid';
    UPDATE public.shop_invitations SET status = 'revoked' WHERE email = '__080i-cash@test.invalid';
    RESET ROLE;
    report := report || CASE WHEN (SELECT status FROM public.shop_invitations WHERE email = '__080i-cash@test.invalid') = 'revoked'
      THEN E'\nPASS T5 manager renews and revokes a cashier invitation' ELSE E'\nFAIL T5 revoke had no effect' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T5 ' || SQLERRM;
  END;

  -- T6 manager: cannot add a manager or viewer row, cannot promote a cashier, cannot touch another manager or a viewer
  v_n := 0;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__080new@test.invalid', 'manager', true); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__080new@test.invalid', 'viewer', true); EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_users SET role = 'manager' WHERE shop_id = v_shop AND user_id = c_cash; EXCEPTION WHEN insufficient_privilege THEN v_n := v_n + 1; END;
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  UPDATE public.shop_users SET active = false WHERE shop_id = v_shop AND user_id IN (c_mgr2, c_view, c_owner);
  DELETE FROM public.shop_users WHERE shop_id = v_shop AND user_id IN (c_mgr2, c_view, c_owner);
  RESET ROLE;
  report := report || CASE WHEN v_n = 3
      AND (SELECT count(*) FROM public.shop_users WHERE shop_id = v_shop AND user_id IN (c_mgr2, c_view, c_owner) AND active) = 3
      AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_cash) = 'cashier'
      AND NOT EXISTS (SELECT 1 FROM public.shop_users WHERE user_id = c_new)
    THEN E'\nPASS T6 manager: add manager/viewer, promote cashier refused; other manager, viewer, owner untouched'
    ELSE E'\nFAIL T6 only ' || v_n || ' of 3 refused, or rows changed' END;

  -- T7 manager: adds, switches off and removes a cashier; edits its own profile; cannot change own role
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__080new@test.invalid', 'cashier', true);
    UPDATE public.shop_users SET active = false WHERE shop_id = v_shop AND user_id = c_new;
    DELETE FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_new;
    UPDATE public.shop_users SET display_name = '__080 mgr' WHERE user_id = c_mgr;
    RESET ROLE;
    v_n := 0;
    BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_users SET role = 'viewer' WHERE user_id = c_mgr; EXCEPTION WHEN insufficient_privilege THEN v_n := 1; END;
    RESET ROLE;
    BEGIN SET LOCAL ROLE authenticated; UPDATE public.shop_users SET role = 'cashier' WHERE user_id = c_mgr; v_n := v_n + 100; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;
    report := report || CASE WHEN NOT EXISTS (SELECT 1 FROM public.shop_users WHERE user_id = c_new)
        AND (SELECT display_name FROM public.shop_users WHERE user_id = c_mgr) = '__080 mgr'
        AND v_n = 1 AND (SELECT role FROM public.shop_users WHERE user_id = c_mgr) = 'manager'
      THEN E'\nPASS T7 manager adds/switches off/removes a cashier, edits own profile, own role change (viewer, cashier) refused'
      ELSE E'\nFAIL T7 manager cashier work / own row (role change refused=' || v_n || ')' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T7 ' || SQLERRM;
  END;

  -- T8 the cashier invitation sent by the manager is accepted and gives role cashier
  PERFORM pg_temp.t_as(c_inv);
  SET LOCAL ROLE authenticated;
  v_res := public.accept_shop_invitation(v_tok, c_inv);
  RESET ROLE;
  report := report || CASE WHEN (v_res->>'success')::boolean AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_inv) = 'cashier'
    THEN E'\nPASS T8 cashier invitation from the manager accepted: role cashier' ELSE E'\nFAIL T8 ' || v_res::text END;

  -- T9 a cashier and a viewer see no invitations and cannot invite
  PERFORM pg_temp.t_as(c_cash);
  v_n := 0;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.shop_invitations;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_cash, '__080x3@test.invalid', 'cashier'); v_n := v_n + 100; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 0 THEN E'\nPASS T9 cashier: sees 0 invitations, cannot invite' ELSE E'\nFAIL T9 cashier result ' || v_n END;

  -- T10 owner keeps full control: sees all, invites manager and viewer, promotes, switches off and removes a manager
  PERFORM pg_temp.t_as(c_owner);
  BEGIN
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.shop_invitations WHERE shop_id = v_shop;
    INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_owner, '__080o1@test.invalid', 'manager');
    INSERT INTO public.shop_invitations (shop_id, invited_by_user_id, email, role) VALUES (v_shop, c_owner, '__080o2@test.invalid', 'viewer');
    UPDATE public.shop_invitations SET status = 'revoked' WHERE shop_id = v_shop AND email = '__080i-mgr@test.invalid';
    UPDATE public.shop_users SET role = 'manager' WHERE shop_id = v_shop AND user_id = c_cash;
    UPDATE public.shop_users SET active = false WHERE shop_id = v_shop AND user_id = c_mgr2;
    DELETE FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_mgr2;
    INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (v_shop, c_new, '__080new@test.invalid', 'manager', true);
    RESET ROLE;
    report := report || CASE WHEN v_n = 4
        AND (SELECT status FROM public.shop_invitations WHERE email = '__080i-mgr@test.invalid') = 'revoked'
        AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_cash) = 'manager'
        AND NOT EXISTS (SELECT 1 FROM public.shop_users WHERE user_id = c_mgr2)
        AND (SELECT role FROM public.shop_users WHERE shop_id = v_shop AND user_id = c_new) = 'manager'
      THEN E'\nPASS T10 owner: sees all 4, invites manager/viewer, revokes, promotes, removes and adds managers'
      ELSE E'\nFAIL T10 owner control (saw ' || v_n || ')' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T10 ' || SQLERRM;
  END;

  -- T11 a manager can switch itself off (account page "delete account")
  PERFORM pg_temp.t_as(c_mgr);
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.shop_users SET active = false WHERE user_id = c_mgr;
    RESET ROLE;
    report := report || CASE WHEN (SELECT NOT active FROM public.shop_users WHERE user_id = c_mgr)
      THEN E'\nPASS T11 manager switches itself off' ELSE E'\nFAIL T11 own row not switched off' END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T11 ' || SQLERRM;
  END;

  -- T12 running the migration again: no error, same policies
  PERFORM pg_temp.t_as(NULL);
  BEGIN
    EXECUTE v_body;
    SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
      INTO v_fp_u FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_users';
    SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
      INTO v_fp_i FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shop_invitations';
    report := report || CASE WHEN v_fp_u = 'd65457276eb7bc407fedabdb21c95065' AND v_fp_i = '38c755bad7a1df2a39dc6520dce55eb0'
      THEN E'\nPASS T12 second run changes nothing (new fingerprints)' ELSE E'\nFAIL T12 fingerprints ' || v_fp_u || ' / ' || v_fp_i END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T12 second run: ' || SQLERRM;
  END;

  -- T13 the gates: an unexpected policy on either table stops the migration before any change
  v_n := 0;
  CREATE POLICY __080_extra ON public.shop_invitations FOR SELECT TO authenticated USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '080: shop_invitations policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __080_extra ON public.shop_invitations;
  CREATE POLICY __080_extra ON public.shop_users FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '080: shop_users policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN v_n = 2 AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'shop_users' AND policyname = '__080_extra')
    THEN E'\nPASS T13 an unexpected policy on either table stops the migration' ELSE E'\nFAIL T13 gate refused ' || v_n || ' of 2' END;

  -- T14 the real shop was not touched
  report := report || CASE WHEN (SELECT count(*) FROM public.shop_users WHERE shop_id = c_real) = v_members
      AND (SELECT count(*) FROM public.shop_invitations WHERE shop_id = c_real) = v_invs
    THEN E'\nPASS T14 real shop members and invitations unchanged' ELSE E'\nFAIL T14 real shop changed' END;

  RAISE EXCEPTION '080 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
