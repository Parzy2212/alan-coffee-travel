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
