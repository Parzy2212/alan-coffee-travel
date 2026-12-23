-- ============================================================
--  Test for migration 087 (public key step 1 + PIN guess counter)
--  CHANGES NOTHING: one DO block that always ends in an error ("087 TEST RESULTS ..."), so everything rolls back.
--  Every line should start with PASS. Run as postgres, copy the error text back.
--  Built from docs/test-087.template.sql by scripts/build-migration-test.sh.
-- ============================================================
DO $test$
DECLARE
  c_shop constant uuid := gen_random_uuid();
  c_real constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_cash uuid := gen_random_uuid(); c_own uuid := gen_random_uuid(); c_out uuid := gen_random_uuid();
  v_body text; report text := ''; v text; v_bad text; r record; i int; v_guess text; v_n int;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_st text; v_msg text; v_n int;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true);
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
--  Migration 087: the public key loses the write access no screen needs, and a PIN guesser can no
--  longer clear the wrong-PIN counter with their own PIN (pre-opening list items 5 and 38).
--  Works with the deployed site as it is.
--  Run docs/check-087-live-before.sql and docs/test-087-public_key_step1_pin_guess.sql first.
-- ============================================================
DO $gate$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.cash_check_pin(uuid,text,boolean)', '3af1b9211a2bfdfe48c063082277efab'),
    ('public.pos_shift_start(uuid,text)',        '7929c8722e7bc024b28a305a19f45f9b'),
    ('public.verify_employee_pin(uuid,text)',    '72cb4d1d3bc821fcd7ff9055e6bc0496')) AS t(fn, was)
  LOOP
    SELECT replace(prosrc, E'\r', '') INTO v FROM pg_proc WHERE oid = to_regprocedure(r.fn);
    IF v IS NULL OR (md5(v) <> r.was AND strpos(v, '-- 087') = 0) THEN
      RAISE EXCEPTION '087: % is not the expected one, nothing changed', r.fn;
    END IF;
  END LOOP;
END
$gate$;

-- 1) PIN guesses. The existing counters forgive all wrong PINs after ANY right one, so a cashier could
--    try 9 manager PINs, enter their own, and go on. This one adds up the wrong PINs of the whole shop
--    for a Lao day, and only a manager's PIN clears it. 20 a day before the first wait, so ordinary
--    typing mistakes do not stop a sale. Its row is always locked before any other counter: closing the
--    drawer uses two counters in one go and must not deadlock with an approval on another device.
CREATE OR REPLACE FUNCTION public.pin_guess_scope(p_shop_id uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT 'guess:' || p_shop_id::text || ':' || (now() AT TIME ZONE 'Asia/Vientiane')::date::text
$f$;

CREATE OR REPLACE FUNCTION public.pin_guess_record(p_shop_id uuid, p_found boolean, p_manager boolean) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_scope text := public.pin_guess_scope(p_shop_id);
BEGIN
  IF NOT p_found THEN
    RETURN public.pin_attempt_record(v_scope, false, 20, 60, 1800);
  END IF;
  IF p_manager THEN
    DELETE FROM public.pin_attempts WHERE scope LIKE 'guess:' || p_shop_id::text || ':%';
  END IF;
  RETURN 0;
END
$f$;
REVOKE ALL ON FUNCTION public.pin_guess_scope(uuid), public.pin_guess_record(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;

DO $edit$
DECLARE r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.cash_check_pin(uuid,text,boolean)',
     $o$  v_wait := public.pin_attempt_wait(v_scope);$o$,
     $n$  v_wait := GREATEST(public.pin_attempt_wait(public.pin_guess_scope(p_shop_id)), public.pin_attempt_wait(v_scope));  -- 087$n$),
    ('public.cash_check_pin(uuid,text,boolean)',
     $o$  IF v_id IS NULL THEN$o$,
     $n$  -- the manager-only counter already limits p_manager calls
  IF v_id IS NOT NULL OR p_manager IS NOT TRUE THEN
    PERFORM public.pin_guess_record(p_shop_id, v_id IS NOT NULL, (SELECT role = 'manager' FROM public.employees WHERE id = v_id));
  END IF;
  IF v_id IS NULL THEN$n$),
    ('public.pos_shift_start(uuid,text)',
     $o$  v_wait := public.pin_attempt_wait(v_scope);$o$,
     $n$  v_wait := GREATEST(public.pin_attempt_wait(public.pin_guess_scope(p_shop_id)), public.pin_attempt_wait(v_scope));  -- 087$n$),
    ('public.pos_shift_start(uuid,text)',
     $o$  v_lock := public.pin_attempt_record(v_scope, v_found, 10, 30, 900);$o$,
     $n$  v_lock := GREATEST(public.pin_attempt_record(v_scope, v_found, 10, 30, 900),
                     public.pin_guess_record(p_shop_id, v_found, v_emp.role = 'manager'));$n$)) AS t(fn, old_part, new_part)
  LOOP
    v_def := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    CONTINUE WHEN strpos(v_def, replace(r.new_part, E'\r', '')) > 0;
    v_new := replace(v_def, replace(r.old_part, E'\r', ''), replace(r.new_part, E'\r', ''));
    IF v_new = v_def THEN RAISE EXCEPTION '087: PIN part of % not found', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END
$edit$;

-- verify_employee_pin returned table rows. A caller could ask the web API for "exactly one row": a wrong PIN
-- (no row) then failed the whole request and took the counted mistake back with it, so PINs could be tried
-- without limit. One json value (a list, the same shape the site reads today) cannot be made to fail like that.
DROP FUNCTION IF EXISTS public.verify_employee_pin(uuid, text);
CREATE FUNCTION public.verify_employee_pin(p_shop_id uuid, p_pin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $f$
DECLARE
  -- 087
  v_scope text := 'shop:' || p_shop_id::text;
  v_wait  int;
  v_found jsonb;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);
  v_wait := GREATEST(public.pin_attempt_wait(public.pin_guess_scope(p_shop_id)), public.pin_attempt_wait(v_scope));
  IF v_wait > 0 THEN
    RAISE EXCEPTION 'PIN_LOCKED' USING DETAIL = v_wait::text, HINT = 'retry after ' || v_wait || ' seconds';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'role', e.role, 'photo_url', e.photo_url)), '[]'::jsonb) INTO v_found
  FROM public.employees e
  WHERE e.shop_id = p_shop_id AND e.is_active AND e.pin_hash = crypt(p_pin, e.pin_hash);
  PERFORM public.pin_attempt_record(v_scope, v_found <> '[]'::jsonb, 10, 30, 900);
  PERFORM public.pin_guess_record(p_shop_id, v_found <> '[]'::jsonb, v_found @> '[{"role": "manager"}]');
  RETURN v_found;
END
$f$;
REVOKE ALL ON FUNCTION public.verify_employee_pin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_employee_pin(uuid, text) TO authenticated, service_role;

-- 2) tables anyone could change: now only owner and manager of the shop
DROP POLICY IF EXISTS "anon full access" ON public.alan_insights;
DROP POLICY IF EXISTS "anon all alan_quests" ON public.alan_quests;
DROP POLICY IF EXISTS "anon all alerts" ON public.alerts;
DROP POLICY IF EXISTS "loyalty_tx_anon_all" ON public.loyalty_transactions;
DROP POLICY IF EXISTS f_alan_insights_read ON public.alan_insights;
DROP POLICY IF EXISTS f_alan_insights_update ON public.alan_insights;
DROP POLICY IF EXISTS f_alan_quests_read ON public.alan_quests;
DROP POLICY IF EXISTS f_alan_quests_update ON public.alan_quests;
DROP POLICY IF EXISTS f_alerts_read ON public.alerts;
DROP POLICY IF EXISTS f_alerts_update ON public.alerts;
DROP POLICY IF EXISTS f_loyalty_tx_read ON public.loyalty_transactions;
CREATE POLICY f_alan_insights_read ON public.alan_insights FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager']));
CREATE POLICY f_alan_insights_update ON public.alan_insights FOR UPDATE TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager'])) WITH CHECK (public.real_shop_role_in(ARRAY['owner', 'manager']));
CREATE POLICY f_alan_quests_read ON public.alan_quests FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager']));
CREATE POLICY f_alan_quests_update ON public.alan_quests FOR UPDATE TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager'])) WITH CHECK (public.real_shop_role_in(ARRAY['owner', 'manager']));
CREATE POLICY f_alerts_read ON public.alerts FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager']));
CREATE POLICY f_alerts_update ON public.alerts FOR UPDATE TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager'])) WITH CHECK (public.real_shop_role_in(ARRAY['owner', 'manager']));
-- points rows are written only by the sale / void functions, which run as the table owner
CREATE POLICY f_loyalty_tx_read ON public.loyalty_transactions FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier'])));

-- 3) files: nobody deletes with the public key, and the unused receipts folder is closed.
DO $files$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
           AND ((policyname LIKE 'Public Access %' AND cmd = 'DELETE') OR policyname LIKE 'anon can % purchase receipts')
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END
$files$;
DROP POLICY IF EXISTS purchase_receipts_no_anon ON storage.objects;
CREATE POLICY purchase_receipts_no_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id IS DISTINCT FROM 'purchase-receipts') WITH CHECK (bucket_id IS DISTINCT FROM 'purchase-receipts');

-- 4) table rights the public key never uses. Row rules already refuse most of these; TRUNCATE is not
--    covered by row rules at all. The contact form keeps its INSERT. Sending guide reviews is closed: no
--    page offers it, and anyone could fill the public guide pages with it.
DROP POLICY IF EXISTS "public insert reviews" ON public.guide_reviews;
DO $rights$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname, c.relkind FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
           AND pg_get_userbyid(c.relowner) = 'postgres'
  LOOP
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM anon', r.relname);
    IF r.relname <> 'inquiries' THEN
      EXECUTE format('REVOKE INSERT ON public.%I FROM anon', r.relname);
    END IF;
  END LOOP;
END
$rights$;

-- 5) functions the public key could call for no reason (signed-in callers keep them)
REVOKE EXECUTE ON FUNCTION public.recalculate_all_recipe_costs(), public.calculate_recipe_cost(uuid), public.refresh_review_aggregates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_all_recipe_costs(), public.calculate_recipe_cost(uuid) TO authenticated, service_role;
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '160279a9471e1d6bbda1463f8fdbedbe' THEN
    RAISE EXCEPTION '087 TEST: the embedded 087 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  -- a shop of its own: the real shop's counters and staff are not touched
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
  SELECT '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', u || '@local.test', now(), now(), now() FROM unnest(ARRAY[c_cash, c_own, c_out]) u;
  INSERT INTO public.shops (id, slug, name) VALUES (c_shop, 't087-' || c_shop, 'T087');
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (c_shop, c_cash, c_cash || '@local.test', 'cashier', true), (c_real, c_own, c_own || '@local.test', 'owner', true);
  INSERT INTO public.employees (shop_id, name, role, is_active, pin_hash) VALUES
    (c_shop, 'T cashier', 'cashier', true, extensions.crypt('1111', extensions.gen_salt('bf', 4))), (c_shop, 'T manager', 'manager', true, extensions.crypt('9999', extensions.gen_salt('bf', 4)));
  v_guess := public.pin_guess_scope(c_shop);

  -- T1 the hole itself: 9 wrong, own PIN, 9 wrong, own PIN ... must stop, and stay stopped for the own PIN too
  v_n := 0; v_bad := '';
  FOR i IN 1..60 LOOP
    v := pg_temp.t_run(c_cash, format('SELECT public.pos_shift_start(%L, %L)::text', c_shop, CASE WHEN i % 10 = 0 THEN '1111' ELSE '0000' END));
    EXIT WHEN v LIKE '%PIN_LOCKED%';
    IF v LIKE 'E%' THEN v_bad := v; EXIT; END IF;
    IF i % 10 <> 0 THEN v_n := v_n + 1; END IF;
  END LOOP;
  report := report || CASE WHEN v LIKE '%PIN_LOCKED%' AND v_n = 20 AND v_bad = '' THEN E'\nPASS T1 a cashier entering their own PIN in between is stopped after 20 wrong PINs' ELSE E'\nFAIL T1 ' || v_n || ' ' || COALESCE(v, '') || v_bad END;
  -- T2 the same wait holds at the drawer and in the old PIN function
  report := report || CASE WHEN pg_temp.t_run(c_cash, format('SELECT public.verify_employee_pin(%L, ''1111'')::text', c_shop)) LIKE '%PIN_LOCKED%'
      AND (public.cash_check_pin(c_shop, '1111', false) ->> 'error') = 'locked' AND (public.cash_check_pin(c_shop, '9999', true) ->> 'error') = 'locked'
    THEN E'\nPASS T2 the wait covers shift start, cash drawer and approval alike' ELSE E'\nFAIL T2' END;
  -- T3 when the wait is over a manager PIN clears it, a cashier PIN does not
  UPDATE public.pin_attempts SET locked_until = NULL WHERE scope = v_guess;
  PERFORM public.cash_check_pin(c_shop, '1111', false);
  SELECT fail_count INTO v_n FROM public.pin_attempts WHERE scope = v_guess;
  PERFORM public.cash_check_pin(c_shop, '9999', true);
  report := report || CASE WHEN v_n = 20 AND NOT EXISTS (SELECT 1 FROM public.pin_attempts WHERE scope = v_guess AND fail_count > 0)
    THEN E'\nPASS T3 only a manager PIN clears the count' ELSE E'\nFAIL T3 ' || COALESCE(v_n::text, 'none') END;
  -- T4 drawer guesses count too, manager-only guesses keep their own stricter counter; ordinary mistakes do not stop anyone
  FOR i IN 1..4 LOOP PERFORM public.cash_check_pin(c_shop, '0000', false); PERFORM public.cash_check_pin(c_shop, '0000', true); END LOOP;
  SELECT fail_count INTO v_n FROM public.pin_attempts WHERE scope = v_guess;
  v := pg_temp.t_run(c_cash, format('SELECT public.pos_shift_start(%L, ''1111'')::text', c_shop));
  report := report || CASE WHEN v_n = 4 AND v LIKE 'ok:%"success": true%' THEN E'\nPASS T4 a few mistakes do not block a sale; approval mistakes keep their own counter' ELSE E'\nFAIL T4 ' || COALESCE(v_n::text, 'none') || v END;

  -- T5 who can do what on the four open tables. Counted on one row of each that is made here.
  INSERT INTO public.alerts (type, severity, message) SELECT type, severity, 't087' FROM (VALUES ('low_stock', 'low')) x(type, severity);
  v_bad := '';
  FOR r IN SELECT unnest(ARRAY['alerts', 'alan_quests', 'alan_insights', 'loyalty_transactions']) AS t LOOP
    v := pg_temp.t_run(NULL, format('SELECT count(*) FROM public.%I', r.t)); IF v <> 'ok:0' THEN v_bad := v_bad || ' anon reads ' || r.t || ' ' || v; END IF;
    v := pg_temp.t_run(c_out, format('SELECT count(*) FROM public.%I', r.t)); IF v <> 'ok:0' THEN v_bad := v_bad || ' stranger reads ' || r.t || ' ' || v; END IF;
    v := pg_temp.t_run(NULL, format('DELETE FROM public.%I', r.t)); IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' anon deletes ' || r.t || ' ' || v; END IF;
    v := pg_temp.t_run(c_out, format('DELETE FROM public.%I', r.t)); IF v <> 'ok:0 rows' THEN v_bad := v_bad || ' stranger deletes ' || r.t || ' ' || v; END IF;
  END LOOP;
  IF pg_temp.t_run(c_own, 'SELECT count(*) FROM public.alerts WHERE message = ''t087''') <> 'ok:1' THEN v_bad := v_bad || ' owner cannot read alerts'; END IF;
  IF pg_temp.t_run(c_own, 'UPDATE public.alerts SET status = ''acknowledged'' WHERE message = ''t087''') <> 'ok:1 rows' THEN v_bad := v_bad || ' owner cannot update alerts'; END IF;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T5 alerts, quests, insights, points: public key and strangers read and change nothing, the owner still can' ELSE E'\nFAIL T5' || v_bad END;

  -- T6 rights left to the public key
  SELECT string_agg(c.relname || ':' || a.privilege_type, ' ') INTO v_bad FROM pg_class c, aclexplode(c.relacl) a
  WHERE c.relnamespace = 'public'::regnamespace AND a.grantee = 'anon'::regrole AND c.relkind IN ('r', 'p', 'v', 'm') AND a.privilege_type NOT IN ('SELECT', 'MAINTAIN')
    AND NOT (a.privilege_type = 'INSERT' AND c.relname = 'inquiries');
  report := report || CASE WHEN v_bad IS NULL THEN E'\nPASS T6 on every table the public key keeps reading rights only, plus sending the contact form' ELSE E'\nFAIL T6 ' || v_bad END;

  -- T7 files
  SELECT string_agg(policyname, ', ') INTO v_bad FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE' AND cmd IN ('DELETE', 'ALL') AND ('anon' = ANY (roles) OR 'public' = ANY (roles));
  report := report || CASE WHEN v_bad IS NULL AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname LIKE 'anon can % purchase receipts')
      AND pg_temp.t_run(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''purchase-receipts'', ''t087.jpg'')') LIKE 'E42501%'
    THEN E'\nPASS T7 no file can be deleted with the public key; the receipts folder is closed' ELSE E'\nFAIL T7 ' || COALESCE(v_bad, '') END;

  -- T8 what the deployed site still needs keeps working
  v_bad := '';
  FOREACH v IN ARRAY ARRAY['SELECT count(*) FROM public.recipes', 'SELECT count(*) FROM public.inventory', 'SELECT count(*) FROM public.menu_variants', 'SELECT count(*) FROM public.shops',
    'SELECT count(*) FROM public.categories', 'SELECT count(*) FROM public.destinations', 'SELECT public.get_site_settings()::text', 'SELECT count(*) FROM public.get_queue_display()',
    'INSERT INTO public.inquiries (name, message) VALUES (''t087'', ''t087'')'] LOOP
    IF pg_temp.t_run(NULL, v) NOT LIKE 'ok:%' THEN v_bad := v_bad || ' ' || v; END IF;
  END LOOP;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T8 the reads of the deployed site and the contact form still work' ELSE E'\nFAIL T8' || v_bad END;

  -- T10 one value, never a set of rows: a set could be asked for as "exactly one", which undid the counting
  v := pg_temp.t_run(c_cash, format('SELECT public.verify_employee_pin(%L, ''0000'')::text', c_shop)) || pg_temp.t_run(c_cash, format('SELECT public.verify_employee_pin(%L, ''9999'') -> 0 ->> ''role''', c_shop));
  report := report || CASE WHEN v = 'ok:[]ok:manager' AND (SELECT NOT proretset AND prorettype = 'jsonb'::regtype FROM pg_proc WHERE oid = 'public.verify_employee_pin(uuid,text)'::regprocedure)
      AND NOT has_function_privilege('anon', 'public.verify_employee_pin(uuid,text)', 'EXECUTE')
    THEN E'\nPASS T10 the old PIN function answers with one value, an empty list for a wrong PIN' ELSE E'\nFAIL T10 ' || v END;

  -- T9 helpers closed, second run harmless, gate works
  v_bad := '';
  IF pg_temp.t_run(c_own, format('SELECT public.pin_guess_record(%L, true, true)::text', c_shop)) NOT LIKE 'E42501%' THEN v_bad := ' a signed-in person can clear the count'; END IF;
  EXECUTE v_body;
  CREATE OR REPLACE FUNCTION public.cash_check_pin(p_shop_id uuid, p_pin text, p_manager boolean) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $f$ SELECT '{}'::jsonb $f$;
  BEGIN EXECUTE v_body; v_bad := v_bad || ' gate let a different body through';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '087: public.cash_check_pin%' THEN v_bad := v_bad || ' ' || SQLERRM; END IF; END;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T9 nobody can clear the count directly; second run harmless; a changed function stops the migration' ELSE E'\nFAIL T9' || v_bad END;

  RAISE EXCEPTION '087 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
