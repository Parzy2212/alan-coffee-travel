-- Read-only check before migration 082 (staff data for shop members only). Changes nothing.
-- Every "_ok" column should be true. "anon_*" columns show the holes 082 closes (expected true before 082).
-- Counts only; no PIN, salary or personal data is shown.
SELECT
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'staff') = '9d682d310019b270f256a4d6bbcdfbb8'            AS staff_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'staff_schedules') = '80d0c51b41539176fd9cd3cc53c7d972'  AS schedules_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance') = 'cd146412006da88849b490d980785ced'       AS attendance_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'leave_requests') = '5fb6ae9e951273f4671ff661c2538b43'   AS leave_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employee_shifts') = 'c42ef045cc85ff91460d73f25fff0357'  AS shifts_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') = '3a6d5de5773efa6f9d9661ed869a805f'          AS storage_policies_ok,
  (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
     FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employees') = 'b57fc2279744125f72d6b5a9e9acd78e'          AS employees_policies_ok,
  (SELECT string_agg(x.privilege_type || ':' || t.attname, ',' ORDER BY x.privilege_type, t.attname)
     FROM pg_attribute t CROSS JOIN LATERAL aclexplode(t.attacl) x
     WHERE t.attrelid = 'public.employees'::regclass AND x.grantee = 'authenticated'::regrole)
    = 'SELECT:created_at,SELECT:hourly_rate,SELECT:id,SELECT:is_active,SELECT:name,SELECT:notes,SELECT:photo_url,SELECT:role,SELECT:shop_id,SELECT:updated_at' AS employees_column_grants_ok,
  (SELECT string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
     WHERE c.oid = 'public.employees'::regclass AND a.grantee = 'authenticated'::regrole) = 'DELETE,INSERT,MAINTAIN,UPDATE' AS employees_table_grants_ok,
  NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employees' AND 'anon' = ANY (roles))       AS employees_no_anon_policy_ok,
  (SELECT bool_and((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(f)) IS NOT DISTINCT FROM m)
     FROM (VALUES ('public.verify_staff_pin(uuid,text)', '717f0db7014865f8657ec42444429dfb'),
                  ('public.clock_in(uuid,numeric,numeric,text,numeric)', '8138947e0d478dc3f2f54709ea13c528'),
                  ('public.get_staff_today_status()', 'dd1a13f9afdc634a0246d33c3abae916'),
                  ('public.get_staff_analytics()', 'e41828282e990647de5de717d131c8b8'),
                  ('public.get_staff_performance(uuid,integer)', 'f1832efcb70aaf1b3f991a4e3761d99b'),
                  ('public.get_all_staff()', 'e60afbd18c1de56e0b0a93c233154ee2'),
                  ('public.user_shop_ids()', '76d1162592b7e657fa2e1c41474d2176'),
                  ('public.user_shop_ids_by_role(text[])', 'e85e7f54e38cce4a72b439eb834b4db8'),
                  ('public.pin_attempt_wait(text)', '83447306555645160017c5864745dc42'),
                  ('public.pin_attempt_record(text,boolean,integer,integer,integer)', 'ab6a9d6cd36b7e3047dcee498ddbe679'),
                  ('public.compute_performance_score(uuid,date,date,boolean)', '71e1ee0d802b479fe477c3ee002e01c3'),
                  ('public.toggle_staff_active(uuid)', '1545af54b953736e43dc7eed14109f6c')) v(f, m)) AS function_bodies_ok,
  (SELECT md5(string_agg(c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type, ',' ORDER BY c.relname, pg_get_userbyid(a.grantee), a.privilege_type))
     FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
     WHERE c.oid IN ('public.staff'::regclass, 'public.staff_schedules'::regclass, 'public.attendance'::regclass, 'public.leave_requests'::regclass, 'public.employee_shifts'::regclass)
       AND a.grantee IN ('anon'::regrole, 'authenticated'::regrole)) = 'd19b54f52ef35cf7e6787d8713bb8081'                    AS table_grants_ok,
  (SELECT md5(string_agg(pg_get_userbyid(x.grantee) || ':' || x.privilege_type || ':' || t.attname, ',' ORDER BY pg_get_userbyid(x.grantee), x.privilege_type, t.attname))
     FROM pg_attribute t CROSS JOIN LATERAL aclexplode(t.attacl) x
     WHERE t.attrelid = 'public.staff'::regclass AND x.grantee IN ('anon'::regrole, 'authenticated'::regrole)) = 'f97a143c5ea4a74bdd1c9c07e854388b' AS staff_column_grants_ok,
  (SELECT md5(string_agg(p.oid::regprocedure::text || ':' || COALESCE(pg_get_userbyid(NULLIF(a.grantee, 0)), 'PUBLIC') || ':' || a.privilege_type, ',' ORDER BY p.oid::regprocedure::text, COALESCE(pg_get_userbyid(NULLIF(a.grantee, 0)), 'PUBLIC')))
     FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
     WHERE p.oid IN ('public.verify_staff_pin(uuid,text)'::regprocedure, 'public.clock_in(uuid,numeric,numeric,text,numeric)'::regprocedure,
                     'public.get_staff_today_status()'::regprocedure, 'public.get_staff_analytics()'::regprocedure,
                     'public.get_staff_performance(uuid,integer)'::regprocedure, 'public.get_all_staff()'::regprocedure,
                     'public.compute_performance_score(uuid,date,date,boolean)'::regprocedure, 'public.toggle_staff_active(uuid)'::regprocedure)
       AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)) = '6ab6ce240f423ff2d544cf3ae2e0f662'                                        AS function_grants_ok,
  NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('my_staff_ids', 'my_managed_staff_ids', 'staff_photo_path_ok',
                'staff_pin_check', 'clock_in_with_pin', 'clock_out_with_pin', 'get_kiosk_staff', 'set_staff_face', 'decide_leave_request', 'get_staff_private',
                'pos_shift_start', 'pos_shift_end', 'get_employee_hourly_rates', 'set_employee_hourly_rate')) AS no_new_functions_yet_ok,
  pg_get_function_result('public.verify_staff_pin(uuid,text)'::regprocedure) = 'boolean'                                  AS verify_staff_pin_boolean_ok,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'storage.objects'::regclass AND tgname = 'protect_objects_delete')       AS storage_protect_delete_trigger,
  current_setting('server_version_num')::int >= 170000                                                                       AS pg17_for_rollback_ok,
  current_setting('supautils.policy_grants', true) LIKE '%"storage.objects"%'                                                AS postgres_may_create_storage_policies_ok,
  EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'staff-photos' AND public)                                                AS staff_photos_bucket_public_ok,
  EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'storage.objects'::regclass AND i.indisunique
            AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)) = ARRAY['bucket_id', 'name']) AS storage_upsert_key_ok,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_staff_id_date_key') AS attendance_day_key_ok,
  to_regprocedure('extensions.crypt(text,text)') IS NOT NULL                                                                AS crypt_ok,
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE oid IN ('public.user_shop_ids()'::regprocedure, 'public.user_shop_ids_by_role(text[])'::regprocedure)) AS member_helpers_definer_ok,
  (SELECT count(*) FROM public.staff WHERE shop_id IS NULL) = 0                                                              AS staff_all_have_shop_ok,
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'staff' AND policyname = 'anon: write staff')  AS anon_writes_staff,
  has_function_privilege('anon', 'public.clock_in(uuid,numeric,numeric,text,numeric)', 'EXECUTE')                           AS anon_clock_in,
  has_function_privilege('anon', 'public.get_staff_today_status()', 'EXECUTE')                                              AS anon_today_status,
  (SELECT count(*) FROM public.shop_users WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30' AND role = 'cashier' AND active) AS real_shop_active_cashiers,
  (SELECT count(*) FROM public.staff)                                                                                        AS staff_all,
  (SELECT count(*) FROM public.staff WHERE is_active)                                                                        AS staff_active,
  (SELECT count(*) FROM public.attendance)                                                                                   AS attendance_all,
  (SELECT count(*) FROM public.leave_requests)                                                                               AS leave_all,
  (SELECT count(*) FROM public.staff_schedules)                                                                              AS schedules_all,
  (SELECT count(*) FROM public.employee_shifts)                                                                              AS shifts_all,
  (SELECT count(*) FROM storage.objects WHERE bucket_id = 'staff-photos')                                                    AS staff_photo_files,
  (SELECT count(*) FROM public.pin_attempts WHERE scope LIKE 'staff:%')                                                      AS staff_pin_counters,
  (SELECT count(*) FROM public.employees WHERE shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30')                             AS real_shop_employees,
  (SELECT count(*) FROM public.employee_shifts WHERE clocked_out IS NULL)                                                   AS open_pos_shifts;
