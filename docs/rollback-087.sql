-- Rollback of 087: opens the same holes again. Emergency only.
BEGIN;
CREATE OR REPLACE FUNCTION public.cash_check_pin(p_shop_id uuid, p_pin text, p_manager boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_scope text := CASE WHEN p_manager THEN 'void:' ELSE 'cash:' END || p_shop_id::text;
  v_wait  int;
  v_id    uuid;
  v_name  text;
BEGIN
  v_wait := public.pin_attempt_wait(v_scope);
  IF v_wait > 0 THEN
    RETURN jsonb_build_object('error', 'locked', 'wait', v_wait);
  END IF;
  SELECT e.id, e.name INTO v_id, v_name
  FROM public.employees e
  WHERE e.shop_id = p_shop_id AND e.is_active = true
    AND (NOT p_manager OR e.role = 'manager')
    AND COALESCE(p_pin, '') ~ '^[0-9]{4}$'
    AND e.pin_hash = extensions.crypt(p_pin, e.pin_hash)
  LIMIT 1;
  PERFORM public.pin_attempt_record(v_scope, v_id IS NOT NULL, 5, 60, 1800);
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('error', 'invalid_pin');
  END IF;
  RETURN jsonb_build_object('id', v_id, 'name', v_name);
END
$function$;

CREATE OR REPLACE FUNCTION public.pos_shift_start(p_shop_id uuid, p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_scope     text := 'shop:' || p_shop_id::text;
  v_wait      int;
  v_lock      int;
  v_emp       public.employees%ROWTYPE;
  v_found     boolean;
  v_day_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Vientiane') AT TIME ZONE 'Asia/Vientiane';
  v_shift_id  uuid;
  v_in        timestamptz;
  v_closed    int;
BEGIN
  IF p_shop_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']) s WHERE s = p_shop_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can start a POS shift' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(82, hashtext(v_scope));
  v_wait := public.pin_attempt_wait(v_scope);
  IF v_wait > 0 THEN
    RAISE EXCEPTION 'PIN_LOCKED'
      USING DETAIL = v_wait::text,
            HINT = 'retry after ' || v_wait || ' seconds';
  END IF;

  SELECT * INTO v_emp FROM public.employees e
  WHERE e.shop_id = p_shop_id AND e.is_active IS TRUE AND p_pin IS NOT NULL AND e.pin_hash = crypt(p_pin, e.pin_hash)
  ORDER BY e.created_at, e.id
  LIMIT 1;
  v_found := FOUND;
  v_lock := public.pin_attempt_record(v_scope, v_found, 10, 30, 900);
  IF NOT v_found THEN
    RETURN jsonb_build_object('success', false, 'error', 'PIN_WRONG', 'locked_seconds', v_lock);
  END IF;

  -- two devices entering the same PIN at once must not open two shifts
  PERFORM pg_advisory_xact_lock(82, hashtext('shift:' || v_emp.id::text));
  SELECT id, clocked_in INTO v_shift_id, v_in
  FROM public.employee_shifts
  WHERE shop_id = p_shop_id AND employee_id = v_emp.id AND clocked_out IS NULL AND clocked_in >= v_day_start
  ORDER BY clocked_in, id
  LIMIT 1;
  UPDATE public.employee_shifts SET clocked_out = clocked_in
  WHERE shop_id = p_shop_id AND employee_id = v_emp.id AND clocked_out IS NULL AND id IS DISTINCT FROM v_shift_id;
  GET DIAGNOSTICS v_closed = ROW_COUNT;
  IF v_shift_id IS NULL THEN
    INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (p_shop_id, v_emp.id)
    RETURNING id, clocked_in INTO v_shift_id, v_in;
  END IF;

  RETURN jsonb_build_object('success', true,
                            'employee', jsonb_build_object('id', v_emp.id, 'name', v_emp.name, 'role', v_emp.role, 'photo_url', v_emp.photo_url),
                            'shift_id', v_shift_id, 'clocked_in', v_in, 'closed_open_shifts', v_closed);
END;
$function$;

DROP FUNCTION IF EXISTS public.verify_employee_pin(uuid, text);
CREATE FUNCTION public.verify_employee_pin(p_shop_id uuid, p_pin text)
 RETURNS TABLE(id uuid, name text, role text, photo_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_scope text := 'shop:' || p_shop_id::text;
  v_wait int;
  v_n int := 0;
  r record;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);  -- 083
  IF NOT EXISTS (
    SELECT 1 FROM employees e WHERE e.shop_id = p_shop_id
  ) THEN
    RETURN;
  END IF;

  v_wait := pin_attempt_wait(v_scope);
  IF v_wait > 0 THEN
    RAISE EXCEPTION 'PIN_LOCKED'
      USING DETAIL = v_wait::text,
            HINT = 'retry after ' || v_wait || ' seconds';
  END IF;

  FOR r IN
    SELECT e.id, e.name, e.role, e.photo_url
    FROM   employees e
    WHERE  e.shop_id   = p_shop_id
      AND  e.is_active = true
      AND  e.pin_hash  = crypt(p_pin, e.pin_hash)
  LOOP
    id := r.id;
    name := r.name;
    role := r.role;
    photo_url := r.photo_url;
    v_n := v_n + 1;
    RETURN NEXT;
  END LOOP;

  PERFORM pin_attempt_record(v_scope, v_n > 0, 10, 30, 900);
  RETURN;
END;
$function$;

REVOKE ALL ON FUNCTION public.verify_employee_pin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_employee_pin(uuid, text) TO authenticated, service_role;
DROP FUNCTION IF EXISTS public.pin_guess_record(uuid, boolean, boolean);
DROP FUNCTION IF EXISTS public.pin_guess_scope(uuid);
DELETE FROM public.pin_attempts WHERE scope LIKE 'guess:%';
DROP POLICY IF EXISTS f_alan_insights_read ON public.alan_insights;
DROP POLICY IF EXISTS f_alan_insights_update ON public.alan_insights;
DROP POLICY IF EXISTS f_alan_quests_read ON public.alan_quests;
DROP POLICY IF EXISTS f_alan_quests_update ON public.alan_quests;
DROP POLICY IF EXISTS f_alerts_read ON public.alerts;
DROP POLICY IF EXISTS f_alerts_update ON public.alerts;
DROP POLICY IF EXISTS f_loyalty_tx_read ON public.loyalty_transactions;
DROP POLICY IF EXISTS purchase_receipts_no_anon ON storage.objects;
CREATE POLICY "Public Access flrqo9_0" ON storage.objects AS PERMISSIVE FOR DELETE TO anon USING (true);
CREATE POLICY "Public Access lsg847_3" ON storage.objects AS PERMISSIVE FOR DELETE TO anon USING (true);
CREATE POLICY "Public Access lz79te_3" ON storage.objects AS PERMISSIVE FOR DELETE TO anon USING (true);
CREATE POLICY "anon all alan_quests" ON public.alan_quests AS PERMISSIVE FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "anon all alerts" ON public.alerts AS PERMISSIVE FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "anon can read purchase receipts" ON storage.objects AS PERMISSIVE FOR SELECT TO anon USING ((bucket_id = 'purchase-receipts'::text));
CREATE POLICY "anon can update purchase receipts" ON storage.objects AS PERMISSIVE FOR UPDATE TO anon USING ((bucket_id = 'purchase-receipts'::text));
CREATE POLICY "anon can upload purchase receipts" ON storage.objects AS PERMISSIVE FOR INSERT TO anon WITH CHECK ((bucket_id = 'purchase-receipts'::text));
CREATE POLICY "anon full access" ON public.alan_insights AS PERMISSIVE FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "public insert reviews" ON public.guide_reviews AS PERMISSIVE FOR INSERT TO public WITH CHECK (true);
CREATE POLICY loyalty_tx_anon_all ON public.loyalty_transactions AS PERMISSIVE FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.account_events TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.alan_insights TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.alan_quests TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.alerts TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.anomaly_alerts TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.audit_logs TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.cashflow_logs TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.categories TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.conversations TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.cost_base_recipes TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.cost_formulas TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.cost_ingredients TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.customers TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.destinations TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.districts TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.experiences TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.guide_destinations TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.guide_reviews TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.guides TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.inquiries TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.inventory TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.loyalty_transactions TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.marketing_campaigns TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.messages TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.notification_preferences TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.order_items TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.orders TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.purchase_logs TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.recipe_base_ingredients TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.recipe_bases TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.recipe_ingredients TO anon;
GRANT INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.recipes TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.shop_users TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.shops TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.site_settings TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.stock_audit TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.user_preferences TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.v_today_stats TO anon;
GRANT DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON public.v_yesterday_stats TO anon;
GRANT EXECUTE ON FUNCTION public.recalculate_all_recipe_costs(), public.calculate_recipe_cost(uuid), public.refresh_review_aggregates() TO PUBLIC, anon;
COMMIT;
