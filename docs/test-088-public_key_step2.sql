-- ============================================================
--  Test for migration 088 (public key step 2)
--  CHANGES NOTHING: one DO block that always ends in an error ("088 TEST RESULTS ..."), so everything rolls back.
--  Every line should start with PASS. Needs 087 on the database first. Run as postgres, copy the error text back.
--  Built from docs/test-088.template.sql by scripts/build-migration-test.sh.
-- ============================================================
DO $test$
DECLARE
  c_real constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_cash uuid := gen_random_uuid(); c_own uuid := gen_random_uuid(); c_out uuid := gen_random_uuid();
  v_body text; report text := ''; v text; v_bad text; r record; c_inv uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_st text; v_msg text; v_n int;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_user || '@local.test')::text END, true);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true);
    BEGIN
      EXECUTE 'SET LOCAL ROLE ' || CASE WHEN p_user IS NULL THEN 'anon' ELSE 'authenticated' END;
      IF p_sql LIKE 'SELECT%' THEN EXECUTE p_sql INTO v_res; ELSE EXECUTE p_sql; GET DIAGNOSTICS v_n = ROW_COUNT; v_res := v_n || ' rows'; END IF;
      v_res := 'ok:' || COALESCE(v_res, 'null');
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      v_res := 'E' || v_st || ':' || v_msg;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_res;
  END $f$;

  v_body := $body$
-- ============================================================
--  Migration 088: the public key can no longer read the shop's costs, menu table and owner contacts,
--  nor upload or overwrite files (pre-opening list item 5, second half).
--  ONLY after 087 is live AND the site version that signs these reads in is deployed and open devices
--  have reloaded: an older /pos page would stop loading its menu.
--  Run docs/check-088-live-before.sql and docs/test-088-public_key_step2.sql first.
-- ============================================================
DO $gate$
BEGIN
  IF to_regprocedure('public.pin_guess_record(uuid,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION '088: run 087 first, nothing changed';
  END IF;
END
$gate$;

DROP POLICY IF EXISTS "Public read inventory" ON public.inventory;
DROP POLICY IF EXISTS "anon: read inventory" ON public.inventory;
DROP POLICY IF EXISTS "Public read recipes" ON public.recipes;
DROP POLICY IF EXISTS "anon: read recipes" ON public.recipes;
DROP POLICY IF EXISTS menu_variants_read ON public.menu_variants;
DROP POLICY IF EXISTS loyalty_settings_read ON public.loyalty_settings;
DROP POLICY IF EXISTS shops_public_read ON public.shops;
DROP POLICY IF EXISTS f_inventory_read ON public.inventory;
DROP POLICY IF EXISTS f_recipes_read ON public.recipes;
DROP POLICY IF EXISTS f_menu_variants_read ON public.menu_variants;
DROP POLICY IF EXISTS f_loyalty_settings_read ON public.loyalty_settings;
DROP POLICY IF EXISTS f_shops_read ON public.shops;

CREATE POLICY f_inventory_read ON public.inventory FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_recipes_read ON public.recipes FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_menu_variants_read ON public.menu_variants FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_loyalty_settings_read ON public.loyalty_settings FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier', 'viewer'])));
-- own shops only (anyone can sign up, and the row holds the owner's email). The second half lets the
-- sign-up wizard read its new shop back before the membership row exists.
CREATE POLICY f_shops_read ON public.shops FOR SELECT TO authenticated
  USING (id IN (SELECT public.user_shop_ids()) OR owner_email = (auth.jwt() ->> 'email'));
REVOKE SELECT ON public.inventory, public.recipes, public.menu_variants, public.loyalty_settings, public.shops FROM anon;

DO $files$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'Public Access %'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END
$files$;
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '13ca05b9f827695ee22eea2f782c63a8' THEN
    RAISE EXCEPTION '088 TEST: the embedded 088 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
  SELECT '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', u || '@local.test', now(), now(), now() FROM unnest(ARRAY[c_cash, c_own, c_out]) u;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (c_real, c_cash, c_cash || '@local.test', 'cashier', true), (c_real, c_own, c_own || '@local.test', 'owner', true);
  INSERT INTO public.inventory (id, name, unit) VALUES (c_inv, 't088', 'g');

  -- T1 the public key and signed-in strangers read none of it
  v_bad := '';
  FOR r IN SELECT unnest(ARRAY['inventory', 'recipes', 'menu_variants', 'loyalty_settings']) AS t LOOP
    v := pg_temp.t_run(NULL, format('SELECT count(*) FROM public.%I', r.t)); IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' anon ' || r.t || ' ' || v; END IF;
    v := pg_temp.t_run(c_out, format('SELECT count(*) FROM public.%I', r.t)); IF v <> 'ok:0' THEN v_bad := v_bad || ' stranger ' || r.t || ' ' || v; END IF;
    EXECUTE format('SELECT ''ok:'' || count(*) FROM public.%I%s', r.t, CASE WHEN r.t = 'loyalty_settings' THEN format(' WHERE shop_id = %L', c_real) ELSE '' END) INTO v;
    IF pg_temp.t_run(c_cash, format('SELECT count(*) FROM public.%I', r.t)) <> v OR pg_temp.t_run(c_own, format('SELECT count(*) FROM public.%I', r.t)) <> v THEN v_bad := v_bad || ' staff cannot read all of ' || r.t; END IF;
  END LOOP;
  v := pg_temp.t_run(NULL, 'SELECT count(owner_email) FROM public.shops'); IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' anon shops ' || v; END IF;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T1 costs, menu table, VIP settings and shop contacts: closed to the public key; cashier and owner read every row' ELSE E'\nFAIL T1' || v_bad END;

  -- T2 shops: nobody sees other shops; the sign-up wizard creates one, reads it back, and a taken name is refused
  v := pg_temp.t_run(c_out, 'SELECT count(*) FROM public.shops') || pg_temp.t_run(c_own, 'SELECT count(*) FROM public.shops')
    || pg_temp.t_run(c_out, format('INSERT INTO public.shops (slug, name, owner_email) VALUES (''t088-new'', ''T088'', %L) RETURNING id', c_out || '@local.test'))
    || pg_temp.t_run(c_out, 'SELECT count(*) FROM public.shops')
    || left(pg_temp.t_run(c_out, 'INSERT INTO public.shops (slug, name) SELECT ''t088-new'', ''T088'''), 6);
  report := report || CASE WHEN v = 'ok:0ok:1ok:1 rowsok:1E23505' THEN E'\nPASS T2 people see only their own shops; the sign-up wizard can create one, read it back, and is told when a name is taken' ELSE E'\nFAIL T2 ' || v END;

  -- T3 files
  SELECT string_agg(policyname, ', ') INTO v_bad FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE' AND ('anon' = ANY (roles) OR 'public' = ANY (roles)) AND policyname <> 'clock_proofs_insert';
  v := pg_temp.t_run(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''site-assets'', ''t088.jpg'')');
  report := report || CASE WHEN v_bad IS NULL AND v LIKE 'E42501%' THEN E'\nPASS T3 no upload with the public key except the clock-in photo of an open code' ELSE E'\nFAIL T3 ' || COALESCE(v_bad, '') || v END;

  -- T4 public pages
  v_bad := '';
  FOREACH v IN ARRAY ARRAY['SELECT count(*) FROM public.categories', 'SELECT count(*) FROM public.destinations', 'SELECT count(*) FROM public.guides', 'SELECT count(*) FROM public.experiences',
    'SELECT count(*) FROM public.guide_reviews', 'SELECT count(*) FROM public.site_settings', 'SELECT public.get_site_settings()::text', 'SELECT count(*) FROM public.get_queue_display()'] LOOP
    IF pg_temp.t_run(NULL, v) NOT LIKE 'ok:%' THEN v_bad := v_bad || ' ' || v; END IF;
  END LOOP;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T4 the travel pages and the queue screen still read what they show' ELSE E'\nFAIL T4' || v_bad END;

  EXECUTE v_body;
  report := report || E'\nPASS T5 second run harmless';
  RAISE EXCEPTION '088 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
