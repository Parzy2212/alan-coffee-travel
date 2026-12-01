-- Read-only check before migration 081 (bills readable by shop members only; queue screen function). Changes nothing.
-- Every "_ok" column should be true. "anon_*" columns show the hole 081 closes (expected true before 081).
SELECT
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders') = '409867c51779219f4b028788cd4d2966'      AS orders_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'order_items') = '351fc658cdedaba49013bcc7e56f1d13' AS order_items_policies_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.update_queue_status(uuid,text)'::regprocedure) = '9bb25ec3c81f60c7e1690d2c03051c5e'  AS update_queue_status_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_today_orders()'::regprocedure) = 'ea7379a5fba58b28184f6f479f008555'              AS get_today_orders_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_today_pos_queue()'::regprocedure) = '7caefcf81ef32b3dac62cf59d07a7066'           AS get_today_pos_queue_ok,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_queue_performance(integer)'::regprocedure) = '81575a3be9f1575ef044cbb4a4e1479c'  AS get_queue_performance_ok,
  to_regprocedure('public.get_queue_display()') IS NULL                                                                     AS no_queue_display_yet_ok,
  NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.orders'::regclass AND attname = 'ready_at' AND NOT attisdropped) AS no_ready_at_yet_ok,
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE oid IN ('public.user_shop_ids()'::regprocedure, 'public.user_shop_ids_by_role(text[])'::regprocedure)) AS member_helpers_definer_ok,
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_queue_status_check') LIKE '%''collected''%' AS collected_allowed_ok,
  to_regclass('public.menu_variants') IS NOT NULL                                                                           AS menu_variants_ok,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.orders'::regclass)
    AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.order_items'::regclass)                                     AS rls_on_ok,
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders' AND 'anon' = ANY (roles))           AS anon_reads_orders,
  has_function_privilege('anon', 'public.update_queue_status(uuid,text)', 'EXECUTE')                                         AS anon_update_queue,
  has_function_privilege('anon', 'public.get_today_orders()', 'EXECUTE')                                                     AS anon_today_orders,
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.orders'::regclass AND NOT tgisinternal AND tgenabled = 'O')       AS orders_triggers_on,
  (SELECT count(*) FROM public.orders)                                                                                       AS orders_all,
  (SELECT count(*) FROM public.orders WHERE shop_id IS NULL)                                                                 AS orders_shop_null,
  (SELECT count(*) FROM public.order_items)                                                                                  AS order_items_all,
  (SELECT count(*) FROM public.orders WHERE (created_at AT TIME ZONE 'Asia/Vientiane')::date = (now() AT TIME ZONE 'Asia/Vientiane')::date) AS orders_today;
