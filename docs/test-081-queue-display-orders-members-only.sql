-- ============================================================
--  Test for migration 081 (bills readable by shop members only; customer queue screen function;
--  queue status for shop staff only; ready_at + "picked up" = 'collected')
--  CHANGES NOTHING: one DO block that always ends in an error
--  ("081 TEST RESULTS ..."), so everything rolls back, including the test people, shop, menu item,
--  bills and sign-ins. Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 081" is a copy of supabase/migrations/081_queue_display_orders_members_only.sql
--  (this file is built from docs/test-081.template.sql by scripts/build-migration-test.sh).
-- ============================================================
DO $test$
DECLARE
  c_real     constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_staff    constant uuid := 'ff000000-0000-0000-0000-000000000001';
  c_own      uuid := gen_random_uuid();
  c_mgr      uuid := gen_random_uuid();
  c_cash     uuid := gen_random_uuid();
  c_view     uuid := gen_random_uuid();
  c_other    uuid := gen_random_uuid();
  c_none     uuid := gen_random_uuid();
  c_off      uuid := gen_random_uuid();
  v_shop2    uuid;
  v_recipe   uuid;
  v_hot      uuid;
  v_iced     uuid;
  v_def      uuid;
  o9         uuid;
  v_got      text;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid; o6 uuid; o7 uuid; o8 uuid;
  v_test     uuid[];
  v_keys     text[];
  v_want     text[];
  v_items    jsonb;
  v_row      jsonb;
  v_ids      uuid[];
  v_ready    timestamptz;
  v_n        int;
  v_m        int;
  v_res      jsonb;
  report     text := '';
  v_body     text;
  v_orders_n int;
  v_orders_fp text;
  v_role     text;
  v_u        uuid;
  v_a        jsonb;
  v_b        jsonb;
BEGIN
  SELECT count(*), md5(string_agg(id::text || '|' || status || '|' || COALESCE(queue_status, '') || '|' || COALESCE(shop_id::text, ''), ';' ORDER BY id))
    INTO v_orders_n, v_orders_fp FROM public.orders;

  -- ---- body of 081 ----
  v_body := $body$
-- ============================================================
--  081 — bills readable by shop members only; the customer queue screen gets its own narrow function
--
--  Live on production after 080 (checked 2026-12-01):
--    * orders policy anon_queue_read (anon + authenticated, USING status = 'paid') -> anyone with the
--      public key reads every paid bill of every day: customer name, table, total, payment method
--    * orders policy "anon: read active queue display" -> the same for today's waiting/making/ready bills
--    * get_today_orders, get_today_pos_queue, get_queue_performance: anon EXECUTE, every shop's bills
--    * update_queue_status: anon EXECUTE, any order id
--    * the owner's read policies go through get_my_role() (staff table), where the owner has no row,
--      so the back office only saw bills through the anon hole
--  After 081:
--    * orders / order_items: SELECT for signed-in active members of the bill's shop (shop_users);
--      shop_id NULL = the real shop, as in 053 / 072. Realtime on orders follows the same policy.
--      The old staff-table policies are left as they were.
--    * get_queue_display(): anon + authenticated, real shop, today (Asia/Vientiane), paid bills that are
--      waiting / making, or ready for less than 5 minutes; queue number, nickname, items only
--    * update_queue_status: signed-in owner / manager / cashier of the bill's shop; 'ready' stamps
--      orders.ready_at (new column), 'making' clears it, 'collected' (already allowed) = customer picked up
--    * get_today_orders, get_today_pos_queue, get_queue_performance: signed-in active members only,
--      bills of their own shops only; get_today_pos_queue also lists 'ready' bills, so POS can offer
--      "customer picked up"
-- ============================================================

-- 0) policies and functions must be the ones live after 080 (or after 081, so a second run is harmless)
DO $chk$
DECLARE
  v_fp text;
BEGIN
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_fp FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders';
  IF v_fp IS DISTINCT FROM '409867c51779219f4b028788cd4d2966'
     AND v_fp IS DISTINCT FROM 'b4ef46d6efd33fee6f4a1a87ca967955' THEN
    RAISE EXCEPTION '081: orders policies are not the expected ones, nothing changed (fingerprint %)', v_fp;
  END IF;
  SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
    INTO v_fp FROM pg_policies WHERE schemaname = 'public' AND tablename = 'order_items';
  IF v_fp IS DISTINCT FROM '351fc658cdedaba49013bcc7e56f1d13'
     AND v_fp IS DISTINCT FROM '10ec037491bc8ecf1c7da792f80a1386' THEN
    RAISE EXCEPTION '081: order_items policies are not the expected ones, nothing changed (fingerprint %)', v_fp;
  END IF;
  SELECT md5(prosrc) INTO v_fp FROM pg_proc WHERE oid = 'public.update_queue_status(uuid,text)'::regprocedure;
  IF v_fp IS DISTINCT FROM '9bb25ec3c81f60c7e1690d2c03051c5e' AND v_fp IS DISTINCT FROM 'c47f97ab2d49c25ff9bab358df050fca' THEN
    RAISE EXCEPTION '081: update_queue_status is not the expected one, nothing changed (body md5 %)', v_fp;
  END IF;
  SELECT md5(prosrc) INTO v_fp FROM pg_proc WHERE oid = 'public.get_today_orders()'::regprocedure;
  IF v_fp IS DISTINCT FROM 'ea7379a5fba58b28184f6f479f008555' AND v_fp IS DISTINCT FROM '4ae4aee4ace27a43b664802c767cce05' THEN
    RAISE EXCEPTION '081: get_today_orders is not the expected one, nothing changed (body md5 %)', v_fp;
  END IF;
  SELECT md5(prosrc) INTO v_fp FROM pg_proc WHERE oid = 'public.get_today_pos_queue()'::regprocedure;
  IF v_fp IS DISTINCT FROM '7caefcf81ef32b3dac62cf59d07a7066' AND v_fp IS DISTINCT FROM '16be240330110f121d97a4f9d171bc40' THEN
    RAISE EXCEPTION '081: get_today_pos_queue is not the expected one, nothing changed (body md5 %)', v_fp;
  END IF;
  SELECT md5(prosrc) INTO v_fp FROM pg_proc WHERE oid = 'public.get_queue_performance(integer)'::regprocedure;
  IF v_fp IS DISTINCT FROM '81575a3be9f1575ef044cbb4a4e1479c' AND v_fp IS DISTINCT FROM '82b543d1ad5dea82ebe1d0c402a7d361' THEN
    RAISE EXCEPTION '081: get_queue_performance is not the expected one, nothing changed (body md5 %)', v_fp;
  END IF;
END
$chk$;

-- 1) when a bill became ready (the screen drops it 5 minutes later)
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ready_at timestamptz;

-- 2) orders / order_items: no anon read; members of the bill's shop read
DROP POLICY IF EXISTS anon_queue_read ON public.orders;
DROP POLICY IF EXISTS "anon: read active queue display" ON public.orders;

DROP POLICY IF EXISTS orders_member_select ON public.orders;
CREATE POLICY orders_member_select ON public.orders FOR SELECT TO authenticated
  USING (COALESCE(shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids()));

DROP POLICY IF EXISTS order_items_member_select ON public.order_items;
CREATE POLICY order_items_member_select ON public.order_items FOR SELECT TO authenticated
  USING (order_id IN (SELECT o.id FROM public.orders o
                      WHERE COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids())));

-- 3) queue status: staff of the bill's shop only
CREATE OR REPLACE FUNCTION public.update_queue_status(p_order_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shop uuid;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('making', 'ready', 'collected') THEN
    RAISE EXCEPTION 'Invalid queue_status: %', p_status USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) INTO v_shop
  FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']) s WHERE s = v_shop) THEN
    RAISE EXCEPTION 'Only staff of this shop can change the queue' USING ERRCODE = '42501';
  END IF;

  UPDATE public.orders
  SET queue_status = p_status,
      ready_at = CASE
                   WHEN p_status = 'ready' AND queue_status IS DISTINCT FROM 'ready' THEN now()
                   WHEN p_status = 'making' THEN NULL
                   ELSE ready_at
                 END
  WHERE id = p_order_id;
END;
$$;

-- 4) back office / POS reads: signed-in members, their own shops' bills
CREATE OR REPLACE FUNCTION public.get_today_orders()
RETURNS TABLE(id uuid, queue_number integer, status text, total_lak numeric, payment_method text, customer_name text, table_number text, receipt_number text, discount_amount numeric, void_reason text, created_at_vt timestamp with time zone, items jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids()) THEN
    RAISE EXCEPTION 'Only signed-in shop members can read bills' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT
      o.id::uuid,
      o.queue_number::integer,
      o.status::text,
      o.total_lak::numeric,
      o.payment_method::text,
      o.customer_name::text,
      o.table_number::text,
      o.receipt_number::text,
      COALESCE(o.discount_amount, 0)::numeric,
      o.void_reason::text,
      o.created_at::timestamptz,
      COALESCE(
        jsonb_agg(
          jsonb_build_object('name', r.product_name, 'qty', oi.qty, 'note', oi.customization)
          ORDER BY oi.id
        ) FILTER (WHERE oi.id IS NOT NULL),
        '[]'::jsonb
      )
    FROM   public.orders o
    LEFT   JOIN public.order_items oi ON oi.order_id = o.id
    LEFT   JOIN public.recipes r      ON r.id = oi.recipe_id
    WHERE  (o.created_at AT TIME ZONE 'Asia/Vientiane')::date = v_today
      AND  COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids())
    GROUP  BY o.id
    ORDER  BY o.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_today_pos_queue()
RETURNS TABLE(order_id uuid, queue_number integer, queue_status text, summary text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids()) THEN
    RAISE EXCEPTION 'Only signed-in shop members can read the queue' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT o.id, o.queue_number, o.queue_status,
      STRING_AGG(
        CASE WHEN oi.qty > 1 THEN r.product_name || ' x' || oi.qty ELSE r.product_name END
        || CASE WHEN oi.customization IS NOT NULL AND oi.customization <> '' THEN ' · ' || oi.customization ELSE '' END,
        ',  ' ORDER BY oi.id)
      || CASE WHEN o.status = 'test' THEN '  [TEST]' ELSE '' END
    FROM public.orders o
    LEFT JOIN public.order_items oi ON oi.order_id = o.id
    LEFT JOIN public.recipes r      ON r.id = oi.recipe_id
    WHERE o.status IN ('paid', 'test')
      AND (o.queue_status IS NULL OR o.queue_status IN ('waiting', 'making', 'ready'))
      AND o.queue_number IS NOT NULL
      AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date = (now() AT TIME ZONE 'Asia/Vientiane')::date
      AND COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids())
    GROUP BY o.id, o.queue_number, o.queue_status
    ORDER BY o.queue_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_queue_performance(p_days integer DEFAULT 7)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE;
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - (p_days - 1);
  v_peak_hour INTEGER := 0; v_orders_ph NUMERIC := 0; v_today_orders INTEGER := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids()) THEN
    RAISE EXCEPTION 'Only signed-in shop members can read queue figures' USING ERRCODE = '42501';
  END IF;
  SELECT EXTRACT(HOUR FROM o.created_at AT TIME ZONE 'Asia/Vientiane')::INTEGER INTO v_peak_hour
  FROM public.orders o
  WHERE o.status = 'paid' AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE BETWEEN v_since AND v_today
    AND COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids())
  GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1;
  SELECT ROUND(COUNT(*)::NUMERIC / GREATEST(p_days * 16, 1), 1) INTO v_orders_ph
  FROM public.orders o
  WHERE o.status = 'paid' AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE BETWEEN v_since AND v_today
    AND COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids());
  SELECT COUNT(*) INTO v_today_orders
  FROM public.orders o
  WHERE o.status = 'paid' AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE = v_today
    AND COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) IN (SELECT public.user_shop_ids());
  RETURN jsonb_build_object('peak_hour', COALESCE(v_peak_hour, 0), 'orders_per_hour', COALESCE(v_orders_ph, 0), 'today_orders', COALESCE(v_today_orders, 0));
END;
$$;

-- 5) the customer queue screen (no sign-in): what the card shows, nothing else.
--    key is an opaque per-bill value for React keys; the bill id is not handed out.
--    Hot/iced, sweetness and shots come from the structured columns when set; otherwise from the
--    POS customization text ("หวานน้อย · เย็น · extra shot x2 · <note>"), because menu items with only
--    the 'default' variant keep hot/iced in that text. The text itself (staff notes) is never returned.
CREATE OR REPLACE FUNCTION public.get_queue_display()
RETURNS TABLE(key text, queue_number integer, customer_name text, queue_status text, items jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT md5(o.id::text),
         o.queue_number,
         o.customer_name,
         COALESCE(o.queue_status, 'waiting'),
         COALESCE(
           (SELECT jsonb_agg(jsonb_build_object(
                     'name', r.product_name,
                     'qty', oi.qty,
                     'temp', COALESCE(CASE WHEN v.kind IN ('hot', 'iced') THEN v.kind END,
                                      CASE WHEN c.parts && ARRAY['เย็น', 'ເຢັນ', 'Iced'] THEN 'iced'
                                           WHEN c.parts && ARRAY['ร้อน', 'ຮ້ອນ', 'Hot', 'อุ่น'] THEN 'hot' END),
                     'sweetness', COALESCE(oi.sweetness,
                                           CASE WHEN c.parts && ARRAY['ไม่หวาน'] THEN 'none'
                                                WHEN c.parts && ARRAY['หวานน้อย'] THEN 'less'
                                                WHEN c.parts && ARRAY['หวานปกติ'] THEN 'normal'
                                                WHEN c.parts && ARRAY['หวานมาก'] THEN 'more' END),
                     'extra_shots', CASE WHEN oi.extra_shots > 0 THEN oi.extra_shots
                                         ELSE COALESCE((SELECT COALESCE(substring(x FROM '^extra shot x([1-9])$')::int, 1)
                                                        FROM unnest(c.parts) x WHERE x ~ '^extra shot( x[1-9])?$' LIMIT 1), 0) END)
                   ORDER BY oi.created_at, oi.id)
            FROM public.order_items oi
            LEFT JOIN public.recipes r ON r.id = oi.recipe_id
            LEFT JOIN public.menu_variants v ON v.id = oi.variant_id
            CROSS JOIN LATERAL (SELECT ARRAY(SELECT btrim(x) FROM unnest(string_to_array(COALESCE(oi.customization, ''), '·')) x) AS parts) c
            WHERE oi.order_id = o.id),
           '[]'::jsonb)
  FROM public.orders o
  WHERE COALESCE(o.shop_id, '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) = '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid
    AND o.status = 'paid'
    AND o.queue_number IS NOT NULL
    AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date = (now() AT TIME ZONE 'Asia/Vientiane')::date
    AND (o.queue_status IS NULL
         OR o.queue_status IN ('waiting', 'making')
         OR (o.queue_status = 'ready' AND o.ready_at > now() - interval '5 minutes'))
  ORDER BY o.queue_number;
$$;

-- 6) who may call what
REVOKE ALL ON FUNCTION public.update_queue_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_today_orders() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_today_pos_queue() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_queue_performance(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_queue_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_today_orders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_today_pos_queue() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_queue_performance(integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_queue_display() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_queue_display() TO anon, authenticated;
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/081_queue_display_orders_members_only.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '4e1e70ec5c344c051e1cf7fd85bdab5f' THEN
    RAISE EXCEPTION '081 TEST: the embedded 081 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  -- test bills must not send Telegram messages (rolled back with the rest)
  ALTER TABLE public.orders DISABLE TRIGGER trg_large_order_telegram;
  ALTER TABLE public.orders DISABLE TRIGGER trg_order_void_telegram;

  CREATE FUNCTION pg_temp.t_as(p_user uuid) RETURNS void LANGUAGE sql AS $f$
    SELECT set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true),
           set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true) $f$;
  -- throw-away sign-ins (no password, nobody can log in with them)
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_own,   'authenticated', 'authenticated', '__081own@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,   'authenticated', 'authenticated', '__081mgr@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,  'authenticated', 'authenticated', '__081cash@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_view,  'authenticated', 'authenticated', '__081view@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_other, 'authenticated', 'authenticated', '__081other@test.invalid', now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_none,  'authenticated', 'authenticated', '__081none@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_off,   'authenticated', 'authenticated', '__081off@test.invalid',   now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__081-' || c_own, '__081 other shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (c_real,  c_own,   '__081own@test.invalid',   'owner',   true),
    (c_real,  c_mgr,   '__081mgr@test.invalid',   'manager', true),
    (c_real,  c_cash,  '__081cash@test.invalid',  'cashier', true),
    (c_real,  c_view,  '__081view@test.invalid',  'viewer',  true),
    (c_real,  c_off,   '__081off@test.invalid',   'manager', false),
    (v_shop2, c_other, '__081other@test.invalid', 'owner',   true);
  INSERT INTO public.recipes (product_name, price_lak, shop_id) VALUES ('__081 latte', 1, c_real) RETURNING id INTO v_recipe;
  INSERT INTO public.menu_variants (recipe_id, kind, price_lak) VALUES (v_recipe, 'hot', 1) RETURNING id INTO v_hot;
  INSERT INTO public.menu_variants (recipe_id, kind, price_lak) VALUES (v_recipe, 'iced', 1) RETURNING id INTO v_iced;
  INSERT INTO public.menu_variants (recipe_id, kind, price_lak) VALUES (v_recipe, 'default', 1) ON CONFLICT (recipe_id, kind) DO NOTHING;
  SELECT id INTO v_def FROM public.menu_variants WHERE recipe_id = v_recipe AND kind = 'default';

  -- bills: o1 real waiting, o2 shop NULL making, o3 ready 2 min ago, o4 ready 6 min ago, o5 collected,
  --        o6 other shop, o7 two days ago, o8 void
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, table_number, queue_number, queue_status, ready_at, created_at)
  VALUES (c_real, c_staff, 'paid', 50000, 'cash', 'Noy', 'T9', 9001, 'waiting', NULL, now()) RETURNING id INTO o1;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, created_at)
  VALUES (NULL, c_staff, 'paid', 30000, 'transfer', 'Kham', 9002, 'making', now()) RETURNING id INTO o2;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, ready_at, created_at)
  VALUES (c_real, c_staff, 'paid', 30000, 'cash', 'Bee', 9003, 'ready', now() - interval '2 minutes', now()) RETURNING id INTO o3;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, ready_at, created_at)
  VALUES (c_real, c_staff, 'paid', 30000, 'cash', 'Old', 9004, 'ready', now() - interval '6 minutes', now()) RETURNING id INTO o4;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, ready_at, created_at)
  VALUES (c_real, c_staff, 'paid', 30000, 'cash', 'Gone', 9005, 'collected', now() - interval '1 minute', now()) RETURNING id INTO o5;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, created_at)
  VALUES (v_shop2, c_staff, 'paid', 30000, 'cash', 'Other', 9006, 'waiting', now()) RETURNING id INTO o6;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, created_at)
  VALUES (c_real, c_staff, 'paid', 30000, 'cash', 'Past', 9007, 'waiting', now() - interval '2 days') RETURNING id INTO o7;
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, created_at)
  VALUES (c_real, c_staff, 'void', 30000, 'cash', 'Void', 9008, 'waiting', now()) RETURNING id INTO o8;
  v_test := ARRAY[o1, o2, o3, o4, o5, o6, o7, o8];
  INSERT INTO public.order_items (order_id, recipe_id, variant_id, qty, unit_price_lak, sweetness, extra_shots, customization) VALUES
    (o1, v_recipe, v_hot, 2, 20000, 'less', 1, '__081 staff note'),
    (o1, v_recipe, NULL,  1, 10000, NULL,   0, NULL),
    (o2, v_recipe, v_hot, 1, 30000, 'normal', 0, NULL),
    (o6, v_recipe, v_hot, 1, 30000, 'normal', 0, NULL);

  -- T1 structure
  report := report || CASE WHEN NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('orders', 'order_items')
                                              AND ('anon' = ANY (roles) OR 'public' = ANY (roles)))
      AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders' AND policyname = 'orders_member_select' AND cmd = 'SELECT' AND roles = '{authenticated}')
      AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'order_items' AND policyname = 'order_items_member_select' AND cmd = 'SELECT' AND roles = '{authenticated}')
      AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.orders'::regclass)
      AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.order_items'::regclass)
      AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.orders'::regclass AND attname = 'ready_at' AND NOT attisdropped)
      AND (SELECT bool_and(prosecdef AND 'search_path=public, pg_temp' = ANY (proconfig)) FROM pg_proc WHERE oid IN (
             'public.update_queue_status(uuid,text)'::regprocedure, 'public.get_today_orders()'::regprocedure,
             'public.get_today_pos_queue()'::regprocedure, 'public.get_queue_performance(integer)'::regprocedure,
             'public.get_queue_display()'::regprocedure))
      AND NOT has_function_privilege('anon', 'public.update_queue_status(uuid,text)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.get_today_orders()', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.get_today_pos_queue()', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.get_queue_performance(integer)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.update_queue_status(uuid,text)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.get_today_orders()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.get_today_pos_queue()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.get_queue_performance(integer)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.get_queue_display()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.get_queue_display()', 'EXECUTE')
    THEN E'\nPASS T1 no anon policy on orders / order_items, member policies, RLS on, ready_at, 5 functions definer + search_path, grants'
    ELSE E'\nFAIL T1 structure / grants' END;

  -- T2 anon reads no bills and no bill items
  PERFORM pg_temp.t_as(NULL);
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_n FROM public.orders;
  SELECT count(*) INTO v_m FROM public.order_items;
  RESET ROLE;
  report := report || CASE WHEN v_n = 0 AND v_m = 0 THEN E'\nPASS T2 anon sees 0 bills and 0 bill items'
    ELSE E'\nFAIL T2 anon sees ' || v_n || ' bills / ' || v_m || ' items' END;

  -- T3 anon cannot call the 4 restricted functions
  v_n := 0;
  BEGIN SET LOCAL ROLE anon; PERFORM public.update_queue_status(o1, 'ready'); EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM LIKE 'permission denied for function%' THEN v_n := v_n + 1; END IF; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE anon; PERFORM * FROM public.get_today_orders(); EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM LIKE 'permission denied for function%' THEN v_n := v_n + 1; END IF; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE anon; PERFORM * FROM public.get_today_pos_queue(); EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM LIKE 'permission denied for function%' THEN v_n := v_n + 1; END IF; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE anon; PERFORM public.get_queue_performance(7); EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM LIKE 'permission denied for function%' THEN v_n := v_n + 1; END IF; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 4 AND (SELECT queue_status FROM public.orders WHERE id = o1) = 'waiting'
    THEN E'\nPASS T3 anon: update_queue_status, get_today_orders, get_today_pos_queue, get_queue_performance all refused'
    ELSE E'\nFAIL T3 only ' || v_n || ' of 4 refused' END;

  -- T4 anon queue screen: today's real-shop paid bills waiting / making / ready < 5 min; card fields only
  SET LOCAL ROLE anon;
  SELECT array_agg(d.key ORDER BY d.queue_number) INTO v_keys FROM public.get_queue_display() d
    WHERE d.key IN (SELECT md5(t::text) FROM unnest(v_test) t);
  SELECT to_jsonb(d) INTO v_row FROM public.get_queue_display() d WHERE d.key = md5(o1::text);
  RESET ROLE;
  v_want := ARRAY[md5(o1::text), md5(o2::text), md5(o3::text)];
  v_items := v_row->'items';
  SELECT e INTO v_a FROM jsonb_array_elements(v_items) e WHERE (e->>'qty')::int = 2;
  SELECT e INTO v_b FROM jsonb_array_elements(v_items) e WHERE (e->>'qty')::int = 1;
  report := report || CASE WHEN v_keys = v_want
      AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_row) k) = ARRAY['customer_name', 'items', 'key', 'queue_number', 'queue_status']
      AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_a) k) = ARRAY['extra_shots', 'name', 'qty', 'sweetness', 'temp']
      AND v_row->>'customer_name' = 'Noy' AND (v_row->>'queue_number')::int = 9001 AND v_row->>'queue_status' = 'waiting'
      AND v_a->>'name' = '__081 latte' AND v_a->>'temp' = 'hot' AND v_a->>'sweetness' = 'less' AND (v_a->>'extra_shots')::int = 1
      AND v_b->'temp' = 'null'::jsonb AND v_b->'sweetness' = 'null'::jsonb AND (v_b->>'extra_shots')::int = 0
      AND jsonb_array_length(v_items) = 2
      AND v_row::text NOT LIKE '%T9%' AND v_row::text NOT LIKE '%50000%' AND v_row::text NOT LIKE '%cash%'
      AND v_row::text NOT LIKE '%staff note%' AND v_row::text NOT LIKE '%' || o1::text || '%'
    THEN E'\nPASS T4 anon queue screen: shows bills 1-3 only (not ready 6 min, collected, other shop, 2 days old, void); card fields only, no id / total / table / payment / note'
    ELSE E'\nFAIL T4 queue screen ' || COALESCE(array_length(v_keys, 1), 0) || ' rows, row ' || COALESCE(v_row::text, 'null') END;

  -- T4b real POS customization text: structured columns win, otherwise the text gives hot/iced, sweetness, shots;
  --     the text itself is never returned. Items are told apart by qty.
  INSERT INTO public.orders (shop_id, staff_id, status, total_lak, payment_method, customer_name, queue_number, queue_status, created_at)
  VALUES (c_real, c_staff, 'paid', 10000, 'cash', 'Text', 9009, 'waiting', now()) RETURNING id INTO o9;
  INSERT INTO public.order_items (order_id, recipe_id, variant_id, qty, unit_price_lak, sweetness, extra_shots, customization) VALUES
    (o9, v_recipe, v_def,  1, 1, 'less',   1, 'หวานน้อย · เย็น · extra shot'),
    (o9, v_recipe, NULL,   2, 1, NULL,     0, 'หวานปกติ · ร้อน'),
    (o9, v_recipe, v_def,  3, 1, NULL,     0, 'ไม่หวาน · อุ่น · extra shot x2 · ขอแก้วใหญ่ __081secret'),
    (o9, v_recipe, v_iced, 4, 1, 'more',   0, 'หวานมาก · เย็น'),
    (o9, v_recipe, v_hot,  5, 1, 'normal', 3, 'ไม่หวาน · เย็น · extra shot'),
    (o9, v_recipe, v_def,  6, 1, 'normal', 0, NULL),
    (o9, v_recipe, v_def,  7, 1, NULL,     0, 'ใส่น้ำแข็งเย็นๆ __081secret');
  SET LOCAL ROLE anon;
  SELECT d.items INTO v_items FROM public.get_queue_display() d WHERE d.key = md5(o9::text);
  RESET ROLE;
  SELECT string_agg((e->>'qty') || ':' || COALESCE(e->>'temp', '-') || '/' || COALESCE(e->>'sweetness', '-') || '/' || (e->>'extra_shots'), ' ' ORDER BY (e->>'qty')::int)
    INTO v_got FROM jsonb_array_elements(v_items) e;
  report := report || CASE WHEN v_got = '1:iced/less/1 2:hot/normal/0 3:hot/none/2 4:iced/more/0 5:hot/normal/3 6:-/normal/0 7:-/-/0'
      AND v_items::text NOT LIKE '%__081secret%' AND v_items::text NOT LIKE '%แก้วใหญ่%'
    THEN E'\nPASS T4b POS text on default / no variant gives hot, iced (อุ่น = hot), sweetness, shots (x2); hot/iced variant, sweetness and shot columns win over the text; "เย็น" inside a note is not iced; note never returned'
    ELSE E'\nFAIL T4b got ' || COALESCE(v_got, 'null') END;
  DELETE FROM public.order_items WHERE order_id = o9;
  DELETE FROM public.orders WHERE id = o9;

  -- T5 a ready bill leaves the screen 5 minutes after it became ready
  UPDATE public.orders SET ready_at = now() - interval '5 minutes 1 second' WHERE id = o3;
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_n FROM public.get_queue_display() d WHERE d.key = md5(o3::text);
  RESET ROLE;
  UPDATE public.orders SET ready_at = now() - interval '4 minutes 59 seconds' WHERE id = o3;
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_m FROM public.get_queue_display() d WHERE d.key = md5(o3::text);
  RESET ROLE;
  report := report || CASE WHEN v_n = 0 AND v_m = 1 THEN E'\nPASS T5 ready 5 min 1 s ago: hidden; 4 min 59 s ago: shown'
    ELSE E'\nFAIL T5 hidden=' || v_n || ' shown=' || v_m END;

  -- T6 cashier: ready stamps ready_at and shows it; picked up (collected) hides it at once; making clears ready_at
  PERFORM pg_temp.t_as(c_cash);
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.update_queue_status(o1, 'ready');
    RESET ROLE;
    SET LOCAL ROLE anon;
    SELECT count(*) INTO v_n FROM public.get_queue_display() d WHERE d.key = md5(o1::text) AND d.queue_status = 'ready';
    RESET ROLE;
    v_n := v_n * (SELECT count(*)::int FROM public.orders WHERE id = o1 AND ready_at = now());
    UPDATE public.orders SET ready_at = now() - interval '1 minute' WHERE id = o1;
    v_ready := now() - interval '1 minute';
    SET LOCAL ROLE authenticated;
    PERFORM public.update_queue_status(o1, 'ready');
    PERFORM public.update_queue_status(o1, 'collected');
    PERFORM public.update_queue_status(o2, 'ready');
    PERFORM public.update_queue_status(o2, 'making');
    RESET ROLE;
    SET LOCAL ROLE anon;
    SELECT count(*) INTO v_m FROM public.get_queue_display() d WHERE d.key = md5(o1::text);
    RESET ROLE;
    report := report || CASE WHEN v_n = 1 AND v_m = 0
        AND (SELECT queue_status = 'collected' AND ready_at = v_ready FROM public.orders WHERE id = o1)
        AND (SELECT queue_status = 'making' AND ready_at IS NULL FROM public.orders WHERE id = o2)
      THEN E'\nPASS T6 cashier: ready -> on screen with ready_at (pressing ready again keeps it); collected -> off screen; shop-NULL bill ready -> making clears ready_at'
      ELSE E'\nFAIL T6 shown=' || v_n || ' after collected=' || v_m END;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; report := report || E'\nFAIL T6 ' || SQLERRM;
  END;

  -- T7 signed in but in no shop, or a switched-off manager of the real shop: no bills, no items, every member function refused
  FOREACH v_u IN ARRAY ARRAY[c_none, c_off] LOOP
  PERFORM pg_temp.t_as(v_u);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.orders WHERE id = ANY (v_test);
  SELECT count(*) INTO v_m FROM public.order_items WHERE order_id = ANY (v_test);
  RESET ROLE;
  v_role := '';
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o3, 'collected'); EXCEPTION WHEN insufficient_privilege THEN v_role := v_role || 'u'; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM * FROM public.get_today_orders(); EXCEPTION WHEN insufficient_privilege THEN v_role := v_role || 'o'; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM * FROM public.get_today_pos_queue(); EXCEPTION WHEN insufficient_privilege THEN v_role := v_role || 'q'; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.get_queue_performance(7); EXCEPTION WHEN insufficient_privilege THEN v_role := v_role || 'p'; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 0 AND v_m = 0 AND v_role = 'uoqp' AND (SELECT queue_status FROM public.orders WHERE id = o3) = 'ready'
    THEN E'\nPASS T7 ' || CASE WHEN v_u = c_none THEN 'signed-in non-member' ELSE 'switched-off manager' END || ': 0 bills, 0 items; update / today orders / POS queue / queue figures refused'
    ELSE E'\nFAIL T7 ' || CASE WHEN v_u = c_none THEN 'non-member' ELSE 'switched-off manager' END || ' bills ' || v_n || ' items ' || v_m || ' refused ' || v_role END;
  END LOOP;

  -- T8 owner of another shop: sees only its own bill, cannot touch the real shop's queue
  PERFORM pg_temp.t_as(c_other);
  SET LOCAL ROLE authenticated;
  SELECT array_agg(id) INTO v_ids FROM public.orders WHERE id = ANY (v_test);
  SELECT count(*) INTO v_m FROM public.order_items WHERE order_id = ANY (v_test);
  SELECT count(*) INTO v_n FROM public.get_today_orders() g WHERE g.id = ANY (v_test);
  RESET ROLE;
  v_role := '';
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o2, 'ready'); EXCEPTION WHEN insufficient_privilege THEN v_role := 'refused'; END;
  RESET ROLE;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.update_queue_status(o6, 'making');
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; v_role := v_role || ' own:' || SQLERRM;
  END;
  report := report || CASE WHEN v_ids = ARRAY[o6] AND v_m = 1 AND v_n = 1 AND v_role = 'refused'
      AND (SELECT queue_status FROM public.orders WHERE id = o2) = 'making'
      AND (SELECT queue_status FROM public.orders WHERE id = o6) = 'making'
    THEN E'\nPASS T8 other shop''s owner: sees only its own bill (+1 item, today list 1); real / shop-NULL bill update refused; own bill update works'
    ELSE E'\nFAIL T8 other owner saw ' || COALESCE(array_length(v_ids, 1), 0) || ' bills, ' || v_m || ' items, today ' || v_n || ', ' || v_role END;

  -- T9 every role of the real shop reads all real + shop-NULL bills and their items, and the member functions
  v_role := '';
  FOREACH v_u IN ARRAY ARRAY[c_own, c_mgr, c_cash, c_view] LOOP
    PERFORM pg_temp.t_as(v_u);
    BEGIN
      SET LOCAL ROLE authenticated;
      SELECT count(*) INTO v_n FROM public.orders WHERE id = ANY (v_test);
      SELECT count(*) INTO v_m FROM public.order_items WHERE order_id = ANY (v_test);
      SELECT array_agg(g.id ORDER BY g.queue_number) INTO v_ids FROM public.get_today_orders() g WHERE g.id = ANY (v_test);
      IF v_n = 7 AND v_m = 3 AND v_ids = ARRAY[o1, o2, o3, o4, o5, o8]
         AND (SELECT array_agg(q.order_id ORDER BY q.queue_number) FROM public.get_today_pos_queue() q WHERE q.order_id = ANY (v_test)) = ARRAY[o2, o3, o4]
         AND public.get_queue_performance(7) ? 'today_orders' THEN
        v_role := v_role || 'y';
      ELSE
        v_role := v_role || 'n(' || v_n || '/' || v_m || ')';
      END IF;
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN RESET ROLE; v_role := v_role || 'e(' || SQLERRM || ')';
    END;
  END LOOP;
  report := report || CASE WHEN v_role = 'yyyy'
    THEN E'\nPASS T9 owner, manager, cashier, viewer: 7 bills (real + shop NULL, not other shop), 3 items, today list 6, POS queue lists making + ready (bills 2-4), queue figures'
    ELSE E'\nFAIL T9 per role ' || v_role END;

  -- T10 viewer cannot change the queue; manager and owner can
  PERFORM pg_temp.t_as(c_view);
  v_n := 0;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o3, 'collected'); EXCEPTION WHEN insufficient_privilege THEN v_n := 1; END;
  RESET ROLE;
  BEGIN
    PERFORM pg_temp.t_as(c_mgr);
    SET LOCAL ROLE authenticated;
    PERFORM public.update_queue_status(o4, 'collected');
    RESET ROLE;
    PERFORM pg_temp.t_as(c_own);
    SET LOCAL ROLE authenticated;
    PERFORM public.update_queue_status(o2, 'ready');
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; v_n := v_n + 100;
  END;
  report := report || CASE WHEN v_n = 1 AND (SELECT queue_status FROM public.orders WHERE id = o3) = 'ready'
      AND (SELECT queue_status FROM public.orders WHERE id = o4) = 'collected'
      AND (SELECT queue_status = 'ready' AND ready_at IS NOT NULL FROM public.orders WHERE id = o2)
    THEN E'\nPASS T10 viewer refused; manager marks picked up; owner marks a shop-NULL bill ready'
    ELSE E'\nFAIL T10 result ' || v_n END;

  -- T11 bad status values and unknown bills
  PERFORM pg_temp.t_as(c_cash);
  v_n := 0;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o3, 'done'); EXCEPTION WHEN SQLSTATE 'P0001' THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o3, 'waiting'); EXCEPTION WHEN SQLSTATE 'P0001' THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(o3, NULL); EXCEPTION WHEN SQLSTATE 'P0001' THEN v_n := v_n + 1; END;
  RESET ROLE;
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.update_queue_status(gen_random_uuid(), 'ready'); EXCEPTION WHEN SQLSTATE 'P0002' THEN v_n := v_n + 1; END;
  RESET ROLE;
  report := report || CASE WHEN v_n = 4 THEN E'\nPASS T11 status done / waiting / NULL refused (P0001), unknown bill refused (P0002)'
    ELSE E'\nFAIL T11 only ' || v_n || ' of 4 refused' END;

  -- T12 running the migration again: no error, same fingerprints, same grants
  PERFORM pg_temp.t_as(NULL);
  BEGIN
    EXECUTE v_body;
    report := report || CASE WHEN
        (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
           FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders') = 'b4ef46d6efd33fee6f4a1a87ca967955'
        AND (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
           FROM pg_policies WHERE schemaname = 'public' AND tablename = 'order_items') = '10ec037491bc8ecf1c7da792f80a1386'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.update_queue_status(uuid,text)'::regprocedure) = 'c47f97ab2d49c25ff9bab358df050fca'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_today_orders()'::regprocedure) = '4ae4aee4ace27a43b664802c767cce05'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_today_pos_queue()'::regprocedure) = '16be240330110f121d97a4f9d171bc40'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_queue_performance(integer)'::regprocedure) = '82b543d1ad5dea82ebe1d0c402a7d361'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_queue_display()'::regprocedure) = '27c740faee10965fe94444ffc893ffd2'
        AND NOT has_function_privilege('anon', 'public.get_today_orders()', 'EXECUTE')
        AND has_function_privilege('anon', 'public.get_queue_display()', 'EXECUTE')
      THEN E'\nPASS T12 second run changes nothing (new fingerprints, grants kept)' ELSE E'\nFAIL T12 fingerprints after second run' END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T12 second run: ' || SQLERRM;
  END;

  -- T13 the gates: an unexpected policy on either table, or a changed function, stops the migration before any change
  v_n := 0;
  CREATE POLICY __081_extra ON public.orders FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '081: orders policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = '__081_extra') THEN '' ELSE E'\nFAIL T13 gate did not keep the extra policy' END;
  DROP POLICY __081_extra ON public.orders;
  CREATE POLICY __081_extra ON public.order_items FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '081: order_items policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __081_extra ON public.order_items;
  CREATE OR REPLACE FUNCTION public.get_today_pos_queue() RETURNS TABLE(order_id uuid, queue_number integer, queue_status text, summary text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN; END; $f$;
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '081: get_today_pos_queue is not the expected one%' THEN v_n := v_n + 1; END IF; END;
  CREATE OR REPLACE FUNCTION public.update_queue_status(p_order_id uuid, p_status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN; END; $f$;
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '081: update_queue_status is not the expected one%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN v_n = 4 AND (SELECT prosrc FROM pg_proc WHERE oid = 'public.get_today_pos_queue()'::regprocedure) LIKE '%RETURN;%'
    THEN E'\nPASS T13 an unexpected policy (orders, order_items) or a changed function (POS queue, update) stops the migration' ELSE E'\nFAIL T13 gate refused ' || v_n || ' of 4' END;

  -- T14 bills that existed before the test were not touched
  report := report || CASE WHEN (SELECT count(*) FROM public.orders WHERE NOT (id = ANY (v_test))) = v_orders_n
      AND (SELECT md5(string_agg(id::text || '|' || status || '|' || COALESCE(queue_status, '') || '|' || COALESCE(shop_id::text, ''), ';' ORDER BY id))
             FROM public.orders WHERE NOT (id = ANY (v_test))) IS NOT DISTINCT FROM v_orders_fp
    THEN E'\nPASS T14 existing bills unchanged (' || v_orders_n || ')' ELSE E'\nFAIL T14 existing bills changed' END;

  RAISE EXCEPTION '081 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
