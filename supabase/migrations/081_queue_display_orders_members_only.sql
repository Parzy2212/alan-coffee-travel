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
