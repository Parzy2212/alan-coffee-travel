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
__BODY__
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '__MD5__' THEN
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
