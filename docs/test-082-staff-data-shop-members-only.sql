-- ============================================================
--  Test for migration 082 (staff data, schedules, attendance, leave, POS shifts and staff photos for
--  shop members only; clock in / out with the PIN checked on the server)
--  CHANGES NOTHING: one DO block that always ends in an error ("082 TEST RESULTS ..."), so everything
--  rolls back, including the test people, shop, employees, staff rows, files and PIN counters.
--  Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 082" is a copy of supabase/migrations/082_staff_data_shop_members_only.sql
--  (this file is built from docs/test-082.template.sql by scripts/build-migration-test.sh).
--  Output never shows real staff data: real rows are only counted / fingerprinted (md5).
-- ============================================================
DO $test$
DECLARE
  c_real   constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_own    uuid := gen_random_uuid();
  c_mgr    uuid := gen_random_uuid();
  c_cash   uuid := gen_random_uuid();
  c_view   uuid := gen_random_uuid();
  c_off    uuid := gen_random_uuid();
  c_other  uuid := gen_random_uuid();
  c_none   uuid := gen_random_uuid();
  v_shop2  uuid;
  e_cash   uuid;
  e_mgr    uuid;
  e_oth    uuid;
  s_cash   uuid;
  s_mgr    uuid;
  s_oth    uuid;
  v_tests  uuid[];
  v_rows0  text;
  v_body   text;
  report   text := '';
  v_log    text;
  v_r      text;
  v_u      uuid;
  v_n      int;
  v_ok     boolean;
  v_today  date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_d0     date;
  lv_a     uuid;
  lv_b     uuid;
  lv_c     uuid;
  v_desc   jsonb := (SELECT jsonb_agg(round(g / 1000.0, 3)) FROM generate_series(1, 128) g);
  v_desc2  jsonb := (SELECT jsonb_agg(round(-g / 1000.0, 3)) FROM generate_series(1, 128) g);
  v_desc_bad jsonb := (SELECT jsonb_agg(g) FROM generate_series(1, 127) g);
  v_url    text;
  v_late   int;
  lv_p     uuid;
  lv_l     uuid;
  lv_60    uuid;
  s_new    uuid;
  e_pos    uuid;
  s_pos    uuid;
  v_pin    text;
  v_ds     timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Vientiane') AT TIME ZONE 'Asia/Vientiane';
  sh_a     uuid;
  sh_b     uuid;
  sh_c     uuid;
  sh_d     uuid;
  v_r2     text;
  v_r3     text;
BEGIN
  -- this test locks staff tables and storage.objects; give up after 5 s rather than queue the app behind it
  PERFORM set_config('lock_timeout', '5s', true);
  -- runs one statement as anon (p_user NULL) or as a signed-in user; returns 'ok:<value or row count>'
  -- or 'E<sqlstate>:<message>[:<detail>]'
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_n bigint; v_st text; v_msg text; v_det text;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true);
    BEGIN
      EXECUTE 'SET LOCAL ROLE ' || CASE WHEN p_user IS NULL THEN 'anon' ELSE 'authenticated' END;
      IF p_sql ~* '^\s*select' THEN
        EXECUTE p_sql INTO v_res;
        v_res := 'ok:' || COALESCE(v_res, 'null');
      ELSE
        EXECUTE p_sql;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_res := 'ok:' || v_n;
      END IF;
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT, v_det = PG_EXCEPTION_DETAIL;
      v_res := 'E' || v_st || ':' || v_msg || CASE WHEN COALESCE(v_det, '') <> '' THEN ':' || v_det ELSE '' END;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_res;
  END $f$;
  -- '' when the result matches the LIKE pattern, otherwise a note for the FAIL line
  CREATE FUNCTION pg_temp.t_exp(p_user uuid, p_sql text, p_like text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text := pg_temp.t_run(p_user, p_sql);
  BEGIN
    RETURN CASE WHEN v_res LIKE p_like THEN '' ELSE ' [' || left(p_sql, 90) || ' => ' || left(v_res, 120) || ']' END;
  END $f$;
  -- count + md5 of every row of the 5 tables, staff photos and staff PIN counters, without the test rows
  -- (POS PIN counters shop:<id> are left out: a test shift login resets / counts them, rolled back at the end)
  CREATE FUNCTION pg_temp.t_rows(p_staff uuid[]) RETURNS text LANGUAGE sql AS $f$
    SELECT concat_ws('|',
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.staff t WHERE NOT (t.id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.attendance t WHERE NOT (t.staff_id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.leave_requests t WHERE t.staff_id IS NULL OR NOT (t.staff_id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.staff_schedules t WHERE NOT (t.staff_id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t.id::text || t.shop_id::text || t.employee_id::text || t.clocked_in::text || COALESCE(t.clocked_out::text, ''), ';' ORDER BY t.id)), '')
         FROM public.employee_shifts t WHERE t.employee_id NOT IN (SELECT s.employee_id FROM public.staff s WHERE s.id = ANY (p_staff) AND s.employee_id IS NOT NULL)),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t.id::text || t.name || COALESCE(t.updated_at::text, ''), ';' ORDER BY t.id)), '') FROM storage.objects t WHERE t.name NOT LIKE '%\_\_082%'),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.scope)), '') FROM public.pin_attempts t
         WHERE NOT (t.scope = ANY (SELECT 'staff:' || x FROM unnest(p_staff) x)) AND t.scope NOT LIKE 'shop:%'))
  $f$;
  -- the migration body locks these tables anyway; locking them first also keeps a real clock-in, upload or
  -- PIN attempt from changing rows between this snapshot and T21 (they wait a few seconds, then go through)
  LOCK TABLE public.staff, public.attendance, public.leave_requests, public.staff_schedules, public.employee_shifts,
             public.pin_attempts, storage.objects IN SHARE ROW EXCLUSIVE MODE;
  v_rows0 := pg_temp.t_rows('{}');

  -- ---- body of 082 ----
  v_body := $body$
-- ============================================================
--  082 — staff data (HR rows, schedules, attendance, leave, POS shifts, staff photos) for shop members only
--
--  Live on production after 081 (checked 2026-12-02, same fingerprints as the local copy):
--    * staff: anon INSERT / UPDATE (every column, incl. salary, id card, face_descriptor) / DELETE
--      through policy "anon: write staff"; the 5 get_my_role() policies match nobody (no staff row has
--      id = auth.uid()); f_staff_shop_read lets a manager read salary / phone / face_descriptor
--    * staff_schedules, attendance, leave_requests, employee_shifts: anon reads / writes / deletes everything
--    * clock_in: anon, no PIN check, no shop check (anyone clocks anyone in, with any GPS / photo)
--    * verify_staff_pin, get_staff_today_status (GPS + clock-in photo links), get_staff_analytics
--      (sales per person), get_staff_performance: anon, every shop
--    * compute_performance_score (writes staff) / toggle_staff_active: anon; nothing in the app calls them
--    * get_all_staff: salary / phone / notes for managers too
--    * storage staff-photos: anon upload / overwrite / list (3 policies), and the 12 "Public Access ..."
--      policies (anon, USING true, every bucket) also cover it
--  Owner decisions 2026-12-02: shop devices (/staff kiosk, /pos) sign in with ONE cashier account;
--  salary / personal HR data owner only; managers manage cashiers' schedules and decide cashiers' leave,
--  may register a face photo, may not edit attendance, may not see HR data; PIN lock stays as 047
--  (scope staff:<id>, 5 wrong -> 60 s doubling to 30 min); leave needs no PIN; staff.pin_code / pin_hash /
--  trigger staff_hash_pin stay; staff-photos stays a public bucket (direct links keep working).
--  After 082 (shop = staff.shop_id; "member" = active shop_users row):
--    * anon: no access to these 5 tables, no staff RPC, no staff-photos rows (restrictive policy)
--    * staff: owner + manager read the 12 non-HR columns of their shop's rows (name, role, photo ...);
--      HR columns (salary, phone, id card, address, emergency contact, face_descriptor, notes, PIN ...)
--      have no SELECT grant for signed-in users at all; the owner reads them through get_all_staff()
--      (pay, phone, notes; managers get NULL there) and get_staff_private() (id card, address, emergency
--      contact), and updates them on the table (owner-only policy, column list below);
--      nobody signed in inserts or deletes staff rows (employees_sync_staff does, as since 056)
--    * get_kiosk_staff(): owner / manager / cashier: active staff of their shop for the kiosk, incl.
--      face_descriptor, the one HR column the kiosk needs (its face check runs in the browser)
--    * clock_in_with_pin / clock_out_with_pin / verify_staff_pin: owner / manager / cashier of the staff's
--      shop; one PIN check, one counter; a wrong PIN is counted and returned (not an error, so the count is
--      kept) with locked_seconds > 0 on the attempt that locks; a locked counter raises PIN_LOCKED
--      (DETAIL = seconds); checks of one counter run one at a time (advisory lock)
--    * attendance: owner + manager read; owner writes; everyone else only through the two RPCs and
--      decide_leave_request
--    * leave_requests: owner + manager read; any owner / manager / cashier adds 'pending' leave for
--      their shop's staff; decide_leave_request() approves / rejects (owner: anyone, manager: cashiers),
--      writing the leave days into attendance; owner may also update / delete on the table
--    * staff_schedules: owner + manager read; owner writes any row, manager rows of cashiers
--    * employee_shifts (worked time = pay: minutes x employees.hourly_rate): members read; only the owner
--      inserts / updates / deletes on the table; the POS opens a shift with pos_shift_start (employee PIN
--      checked here, same counter + limit as verify_employee_pin) and closes it with pos_shift_end; both
--      set the times from the server clock
--    * employees.hourly_rate: owner only (get_employee_hourly_rates / set_employee_hourly_rate); no signed-in
--      user reads or writes the column on the table
--    * staff-photos: owner / manager / cashier add attendance/<staff id>/<file> (no overwrite, so earlier
--      clock-in photos cannot be swapped); only owner / manager read those; owner / manager read + add +
--      overwrite avatars/<staff id>_<file>; nobody signed in deletes
--    * set_staff_face(): owner / manager write avatar_url + face_descriptor of their shop's staff
--  Not touched: the "Public Access ..." policies of the other buckets, sales-summary functions (item 5),
--  orders (081), the get_my_role() policies of other tables, staff.pin_code / pin_hash.
-- ============================================================

-- 0) the live state must be the one checked, the one after 082 (a second run is harmless) or the one
--    after docs/rollback-082.sql (same function bodies without the CR line ends of the originals)
DO $chk$
DECLARE
  v_fp text;
  v_t  text;
BEGIN
  FOR v_t, v_fp IN
    SELECT t, (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
                 FROM pg_policies WHERE schemaname = split_part(t, '.', 1) AND tablename = split_part(t, '.', 2))
    FROM unnest(ARRAY['public.staff', 'public.staff_schedules', 'public.attendance', 'public.leave_requests',
                      'public.employee_shifts', 'storage.objects', 'public.employees']) t
  LOOP
    IF ((v_t, v_fp) IN (('public.staff', '9d682d310019b270f256a4d6bbcdfbb8'), ('public.staff', '9eaff124f66a13fd8c8e72ff0046dfb7'),
                           ('public.staff_schedules', '80d0c51b41539176fd9cd3cc53c7d972'), ('public.staff_schedules', 'a3cee20de914f999e275570608b2b8bb'),
                           ('public.attendance', 'cd146412006da88849b490d980785ced'), ('public.attendance', 'f74f3fd9af2402b10363c46278dd0c49'),
                           ('public.leave_requests', '5fb6ae9e951273f4671ff661c2538b43'), ('public.leave_requests', '729ea5ed155ce95acb06549ac6d45738'),
                           ('public.employee_shifts', 'c42ef045cc85ff91460d73f25fff0357'), ('public.employee_shifts', 'eba4c038858659bdce5bc9118fca5096'),
                           ('storage.objects', '3a6d5de5773efa6f9d9661ed869a805f'), ('storage.objects', '6d65eb81189d612c35842c922e4d0ad0'),
                           ('public.employees', 'b57fc2279744125f72d6b5a9e9acd78e'))) IS NOT TRUE THEN
      RAISE EXCEPTION '082: % policies are not the expected ones, nothing changed (fingerprint %)', v_t, v_fp;
    END IF;
  END LOOP;
  FOR v_t, v_fp IN
    SELECT f, (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(f))
    FROM unnest(ARRAY['public.verify_staff_pin(uuid,text)', 'public.clock_in(uuid,numeric,numeric,text,numeric)',
                      'public.get_staff_today_status()', 'public.get_staff_analytics()', 'public.get_staff_performance(uuid,integer)',
                      'public.get_all_staff()', 'public.user_shop_ids()', 'public.user_shop_ids_by_role(text[])',
                      'public.pin_attempt_wait(text)', 'public.pin_attempt_record(text,boolean,integer,integer,integer)',
                      'public.compute_performance_score(uuid,date,date,boolean)', 'public.toggle_staff_active(uuid)']) f
  LOOP
    IF ((v_t, v_fp) IN (('public.verify_staff_pin(uuid,text)', '717f0db7014865f8657ec42444429dfb'), ('public.verify_staff_pin(uuid,text)', '966a25c72c3fc53a81f05bbbb63952b7'), ('public.verify_staff_pin(uuid,text)', 'b87646f686c2a57f3c646732f9ef5101'),
                           ('public.clock_in(uuid,numeric,numeric,text,numeric)', '8138947e0d478dc3f2f54709ea13c528'),
                           ('public.get_staff_today_status()', 'dd1a13f9afdc634a0246d33c3abae916'), ('public.get_staff_today_status()', '2f2550add7359f8a2e6ef95268b3d01d'), ('public.get_staff_today_status()', '78e02c918cb7d60d0f33cc44f38d88a0'),
                           ('public.get_staff_analytics()', 'e41828282e990647de5de717d131c8b8'), ('public.get_staff_analytics()', '4f71514d3ece01a35a5a5da13d6b9db6'), ('public.get_staff_analytics()', 'be0b6e66e4404706a4b5b558df3f2a08'),
                           ('public.get_staff_performance(uuid,integer)', 'f1832efcb70aaf1b3f991a4e3761d99b'), ('public.get_staff_performance(uuid,integer)', 'f7044af8df05645afea666cf9a4f244b'), ('public.get_staff_performance(uuid,integer)', '0e801b6d6273d841d601eec4a59483d7'),
                           ('public.get_all_staff()', 'e60afbd18c1de56e0b0a93c233154ee2'), ('public.get_all_staff()', '399155f9a9cd37ec1f83f849d4b6cad2'), ('public.get_all_staff()', '879d7976f1243e43c2923fac8ee3667a'),
                           ('public.user_shop_ids()', '76d1162592b7e657fa2e1c41474d2176'),
                           ('public.user_shop_ids_by_role(text[])', 'e85e7f54e38cce4a72b439eb834b4db8'),
                           ('public.pin_attempt_wait(text)', '83447306555645160017c5864745dc42'),
                           ('public.pin_attempt_record(text,boolean,integer,integer,integer)', 'ab6a9d6cd36b7e3047dcee498ddbe679'),
                           ('public.compute_performance_score(uuid,date,date,boolean)', '71e1ee0d802b479fe477c3ee002e01c3'),
                           ('public.toggle_staff_active(uuid)', '1545af54b953736e43dc7eed14109f6c'))) IS NOT TRUE THEN
      RAISE EXCEPTION '082: % is not the expected one, nothing changed (body md5 %)', v_t, v_fp;
    END IF;
  END LOOP;
END
$chk$;

-- 1) helpers for policies (run as the caller's role inside policies, so authenticated may execute them)
CREATE OR REPLACE FUNCTION public.my_staff_ids(p_roles text[])
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id FROM public.staff s
  WHERE s.shop_id IN (SELECT public.user_shop_ids_by_role(p_roles));
$$;

-- owner: every staff row of the shop; manager: rows linked to a cashier POS employee (as 080)
CREATE OR REPLACE FUNCTION public.my_managed_staff_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id FROM public.staff s
  WHERE s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))
  UNION
  SELECT s.id FROM public.staff s
  JOIN public.employees e ON e.id = s.employee_id AND e.shop_id = s.shop_id
  WHERE e.role = 'cashier'
    AND s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['manager']));
$$;

-- paths the app writes: attendance/<staff id>/<file> (kiosk) and avatars/<staff id>_<file> (face photo)
CREATE OR REPLACE FUNCTION public.staff_photo_path_ok(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN split_part(p_name, '/', 1) = 'attendance' AND split_part(p_name, '/', 3) <> '' AND split_part(p_name, '/', 4) = '' THEN
      split_part(p_name, '/', 2) IN (SELECT x::text FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x)
    WHEN split_part(p_name, '/', 1) = 'avatars' AND split_part(p_name, '/', 3) = '' THEN
      substring(split_part(p_name, '/', 2) FROM '^([0-9a-f-]{36})_.') IN (SELECT x::text FROM public.my_staff_ids(ARRAY['owner', 'manager']) x)
    ELSE false
  END;
$$;

-- 2) staff (HR rows)
DROP POLICY IF EXISTS "anon: read active staff" ON public.staff;
DROP POLICY IF EXISTS "anon: write staff" ON public.staff;
DROP POLICY IF EXISTS f_staff_shop_read ON public.staff;
DROP POLICY IF EXISTS "manager: select all staff" ON public.staff;
DROP POLICY IF EXISTS "manager: update staff" ON public.staff;
DROP POLICY IF EXISTS "owner: all on staff" ON public.staff;
DROP POLICY IF EXISTS "staff: select own row" ON public.staff;
DROP POLICY IF EXISTS "staff: update own row" ON public.staff;

REVOKE ALL ON public.staff FROM anon, authenticated;
GRANT SELECT (id, name, name_lo, name_th, role, photo_url, avatar_url, is_active, created_at,
              scheduled_start_time, shop_id, employee_id) ON public.staff TO authenticated;
-- not updatable by anyone signed in: id, name + is_active (copied from employees), created_at, shop_id,
-- employee_id, pin_code, pin_hash, performance_score
GRANT UPDATE (name_th, name_lo, role, phone, salary, salary_type, hourly_rate_lak, hours_per_day, start_date,
              scheduled_start_time, skills, notes, rating, photo_url, avatar_url, face_descriptor,
              address, address_th, address_lo, emergency_contact, emergency_phone, id_card_number) ON public.staff TO authenticated;

DROP POLICY IF EXISTS staff_member_select ON public.staff;
CREATE POLICY staff_member_select ON public.staff FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager'])));
DROP POLICY IF EXISTS staff_owner_update ON public.staff;
CREATE POLICY staff_owner_update ON public.staff FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])))
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])));

-- 3) attendance
DROP POLICY IF EXISTS "anon: all attendance" ON public.attendance;
REVOKE ALL ON public.attendance FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attendance TO authenticated;
DROP POLICY IF EXISTS attendance_member_select ON public.attendance;
CREATE POLICY attendance_member_select ON public.attendance FOR SELECT TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner', 'manager'])));
DROP POLICY IF EXISTS attendance_owner_insert ON public.attendance;
CREATE POLICY attendance_owner_insert ON public.attendance FOR INSERT TO authenticated
  WITH CHECK (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));
DROP POLICY IF EXISTS attendance_owner_update ON public.attendance;
CREATE POLICY attendance_owner_update ON public.attendance FOR UPDATE TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])))
  WITH CHECK (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));
DROP POLICY IF EXISTS attendance_owner_delete ON public.attendance;
CREATE POLICY attendance_owner_delete ON public.attendance FOR DELETE TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));

-- 4) leave_requests
DROP POLICY IF EXISTS "anon all leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "manager: select all leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "manager: update leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "owner: all on leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "staff: insert leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "staff: select own leave_requests" ON public.leave_requests;
DROP POLICY IF EXISTS "staff: update own pending leave_requests" ON public.leave_requests;
REVOKE ALL ON public.leave_requests FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leave_requests TO authenticated;
DROP POLICY IF EXISTS leave_member_select ON public.leave_requests;
CREATE POLICY leave_member_select ON public.leave_requests FOR SELECT TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner', 'manager'])));
DROP POLICY IF EXISTS leave_member_insert_pending ON public.leave_requests;
CREATE POLICY leave_member_insert_pending ON public.leave_requests FOR INSERT TO authenticated
  WITH CHECK (status = 'pending' AND staff_id IN (SELECT public.my_staff_ids(ARRAY['owner', 'manager', 'cashier'])));
DROP POLICY IF EXISTS leave_owner_update ON public.leave_requests;
CREATE POLICY leave_owner_update ON public.leave_requests FOR UPDATE TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])))
  WITH CHECK (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));
DROP POLICY IF EXISTS leave_owner_delete ON public.leave_requests;
CREATE POLICY leave_owner_delete ON public.leave_requests FOR DELETE TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));

-- 5) staff_schedules
DROP POLICY IF EXISTS anon_delete_staff_schedules ON public.staff_schedules;
DROP POLICY IF EXISTS anon_insert_staff_schedules ON public.staff_schedules;
DROP POLICY IF EXISTS anon_select_staff_schedules ON public.staff_schedules;
REVOKE ALL ON public.staff_schedules FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_schedules TO authenticated;
DROP POLICY IF EXISTS schedules_member_select ON public.staff_schedules;
CREATE POLICY schedules_member_select ON public.staff_schedules FOR SELECT TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner', 'manager'])));
DROP POLICY IF EXISTS schedules_managed_insert ON public.staff_schedules;
CREATE POLICY schedules_managed_insert ON public.staff_schedules FOR INSERT TO authenticated
  WITH CHECK (staff_id IN (SELECT public.my_managed_staff_ids()));
DROP POLICY IF EXISTS schedules_managed_update ON public.staff_schedules;
CREATE POLICY schedules_managed_update ON public.staff_schedules FOR UPDATE TO authenticated
  USING (staff_id IN (SELECT public.my_managed_staff_ids()))
  WITH CHECK (staff_id IN (SELECT public.my_managed_staff_ids()));
DROP POLICY IF EXISTS schedules_managed_delete ON public.staff_schedules;
CREATE POLICY schedules_managed_delete ON public.staff_schedules FOR DELETE TO authenticated
  USING (staff_id IN (SELECT public.my_managed_staff_ids()));

-- 6) employee_shifts (POS PIN shifts). Worked time is pay, so like attendance only the owner edits
--    the table; the POS goes through pos_shift_start / pos_shift_end (section 9b).
DROP POLICY IF EXISTS shifts_anon_all ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_shop_member ON public.employee_shifts;
REVOKE ALL ON public.employee_shifts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_shifts TO authenticated;
DROP POLICY IF EXISTS shifts_member_select ON public.employee_shifts;
CREATE POLICY shifts_member_select ON public.employee_shifts FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids()));
DROP POLICY IF EXISTS shifts_staff_insert ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_staff_update ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_owner_insert ON public.employee_shifts;
CREATE POLICY shifts_owner_insert ON public.employee_shifts FOR INSERT TO authenticated
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])));
DROP POLICY IF EXISTS shifts_owner_update ON public.employee_shifts;
CREATE POLICY shifts_owner_update ON public.employee_shifts FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])))
  WITH CHECK (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])));
DROP POLICY IF EXISTS shifts_owner_delete ON public.employee_shifts;
CREATE POLICY shifts_owner_delete ON public.employee_shifts FOR DELETE TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])));

-- 6b) employees.hourly_rate (pay): no signed-in user reads or writes it on the table; the owner uses
--     get_employee_hourly_rates / set_employee_hourly_rate. Every other right stays as 080 left it.
--     Table-wide rights are revoked too (a table-wide SELECT would still cover hourly_rate), then the
--     columns are granted one by one.
REVOKE SELECT, INSERT, UPDATE ON public.employees FROM authenticated;
GRANT SELECT (id, shop_id, name, photo_url, role, is_active, notes, created_at, updated_at),
      INSERT (id, shop_id, name, photo_url, pin_hash, role, is_active, notes, created_at, updated_at),
      UPDATE (id, shop_id, name, photo_url, pin_hash, role, is_active, notes, created_at, updated_at)
  ON public.employees TO authenticated;

-- 7) storage bucket staff-photos. The "Public Access ..." policies give anon every bucket, so a
--    restrictive policy is what actually keeps anon out of this one. Public links still work: public
--    bucket downloads do not go through these policies. A cashier uploads kiosk photos with a plain
--    insert; an upsert would also need read + update rights, which it does not get.
DROP POLICY IF EXISTS "anon: upload staff photos" ON storage.objects;
DROP POLICY IF EXISTS "anon: read staff photos" ON storage.objects;
DROP POLICY IF EXISTS "anon: update staff photos" ON storage.objects;
DROP POLICY IF EXISTS staff_photos_no_anon ON storage.objects;
CREATE POLICY staff_photos_no_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id IS DISTINCT FROM 'staff-photos')
  WITH CHECK (bucket_id IS DISTINCT FROM 'staff-photos');
DROP POLICY IF EXISTS staff_photos_member_select ON storage.objects;
CREATE POLICY staff_photos_member_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'staff-photos' AND public.staff_photo_path_ok(name)
         AND (split_part(name, '/', 1) = 'avatars'
              OR split_part(name, '/', 2) IN (SELECT x::text FROM public.my_staff_ids(ARRAY['owner', 'manager']) x)));
DROP POLICY IF EXISTS staff_photos_member_insert ON storage.objects;
CREATE POLICY staff_photos_member_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'staff-photos' AND public.staff_photo_path_ok(name));
DROP POLICY IF EXISTS staff_photos_member_update ON storage.objects;
CREATE POLICY staff_photos_member_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'staff-photos' AND split_part(name, '/', 1) = 'avatars' AND public.staff_photo_path_ok(name))
  WITH CHECK (bucket_id = 'staff-photos' AND split_part(name, '/', 1) = 'avatars' AND public.staff_photo_path_ok(name));

-- 8) PIN check shared by verify_staff_pin and the clock RPCs (047 counter, scope staff:<id>).
--    Unknown staff or a PIN that is not 4 digits: false, not counted (as before 082).
CREATE OR REPLACE FUNCTION public.staff_pin_check(p_staff_id uuid, p_pin text, OUT ok boolean, OUT locked_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_scope text := 'staff:' || p_staff_id::text;
  v_wait int;
BEGIN
  ok := false;
  locked_seconds := 0;
  IF NOT EXISTS (SELECT 1 FROM public.staff WHERE id = p_staff_id) THEN
    RETURN;
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN
    RETURN;
  END IF;

  -- parallel calls must not get extra guesses before the counter is written
  PERFORM pg_advisory_xact_lock(82, hashtext(v_scope));
  v_wait := public.pin_attempt_wait(v_scope);
  IF v_wait > 0 THEN
    RAISE EXCEPTION 'PIN_LOCKED'
      USING DETAIL = v_wait::text,
            HINT = 'retry after ' || v_wait || ' seconds';
  END IF;

  SELECT e.pin_hash = crypt(p_pin, e.pin_hash)
         AND e.is_active IS TRUE
         AND s.is_active IS TRUE
  INTO ok
  FROM public.staff s
  JOIN public.employees e ON e.id = s.employee_id AND e.shop_id = s.shop_id
  WHERE s.id = p_staff_id;
  ok := COALESCE(ok, false);

  locked_seconds := public.pin_attempt_record(v_scope, ok, 5, 60, 1800);
END;
$$;

-- returns {ok, locked_seconds}: the attempt that locks the counter says so (instead of an error that
-- would roll the counted attempt back)
DROP FUNCTION IF EXISTS public.verify_staff_pin(uuid, text);
CREATE FUNCTION public.verify_staff_pin(p_staff_id uuid, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_ok   boolean;
  v_lock int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can check this PIN' USING ERRCODE = '42501';
  END IF;
  SELECT c.ok, c.locked_seconds INTO v_ok, v_lock FROM public.staff_pin_check(p_staff_id, p_pin) c;
  RETURN jsonb_build_object('ok', v_ok, 'locked_seconds', v_lock);
END;
$$;

-- 9) kiosk: clock in / out with the PIN checked on the server.
--    A wrong PIN returns success false (not an error) so the counted attempt is kept.
CREATE OR REPLACE FUNCTION public.clock_in_with_pin(
  p_staff_id        uuid,
  p_pin             text,
  p_lat             numeric DEFAULT NULL,
  p_lng             numeric DEFAULT NULL,
  p_photo           text    DEFAULT NULL,
  p_distance_meters numeric DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today        date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_ok           boolean;
  v_lock         int;
  v_existing     timestamptz;
  v_sched        time;
  v_late_minutes int := 0;
  v_status       text := 'present';
  v_rows         int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can clock in' USING ERRCODE = '42501';
  END IF;
  SELECT c.ok, c.locked_seconds INTO v_ok, v_lock FROM public.staff_pin_check(p_staff_id, p_pin) c;
  IF NOT v_ok THEN
    RETURN jsonb_build_object('success', false, 'error', 'PIN_WRONG', 'locked_seconds', v_lock);
  END IF;

  SELECT clock_in INTO v_existing FROM public.attendance WHERE staff_id = p_staff_id AND date = v_today;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'ALREADY_CLOCKED_IN', 'clock_in', v_existing);
  END IF;

  -- the scheduled start is a Laos wall-clock time
  SELECT scheduled_start_time INTO v_sched FROM public.staff WHERE id = p_staff_id;
  IF v_sched IS NOT NULL THEN
    v_late_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - ((v_today + v_sched) AT TIME ZONE 'Asia/Vientiane'))) / 60)::int);
    IF v_late_minutes > 0 THEN v_status := 'late'; END IF;
  END IF;

  INSERT INTO public.attendance AS t (staff_id, date, clock_in, clock_in_lat, clock_in_lng, clock_in_photo,
                                 scheduled_start, late_minutes, status, distance_meters)
  VALUES (p_staff_id, v_today, now(), p_lat, p_lng, p_photo, v_sched, v_late_minutes, v_status, p_distance_meters)
  ON CONFLICT (staff_id, date) DO UPDATE
    SET clock_in        = now(),
        clock_in_lat    = p_lat,
        clock_in_lng    = p_lng,
        clock_in_photo  = p_photo,
        scheduled_start = v_sched,
        late_minutes    = v_late_minutes,
        status          = v_status,
        leave_type      = NULL,
        distance_meters = p_distance_meters
    WHERE t.clock_in IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'ALREADY_CLOCKED_IN',
                              'clock_in', (SELECT clock_in FROM public.attendance WHERE staff_id = p_staff_id AND date = v_today));
  END IF;

  RETURN jsonb_build_object('success', true, 'is_late', v_late_minutes > 0, 'late_minutes', v_late_minutes);
END;
$$;

CREATE OR REPLACE FUNCTION public.clock_out_with_pin(p_staff_id uuid, p_pin text, p_photo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_ok    boolean;
  v_lock  int;
  v_att   public.attendance%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can clock out' USING ERRCODE = '42501';
  END IF;
  SELECT c.ok, c.locked_seconds INTO v_ok, v_lock FROM public.staff_pin_check(p_staff_id, p_pin) c;
  IF NOT v_ok THEN
    RETURN jsonb_build_object('success', false, 'error', 'PIN_WRONG', 'locked_seconds', v_lock);
  END IF;

  SELECT * INTO v_att FROM public.attendance WHERE staff_id = p_staff_id AND date = v_today FOR UPDATE;
  IF NOT FOUND OR v_att.clock_in IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'NOT_CLOCKED_IN');
  END IF;
  IF v_att.clock_out IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'ALREADY_CLOCKED_OUT', 'clock_out', v_att.clock_out,
                              'hours_worked', ROUND(EXTRACT(EPOCH FROM (v_att.clock_out - v_att.clock_in)) / 3600.0, 2));
  END IF;

  UPDATE public.attendance SET clock_out = now(), clock_out_photo = p_photo WHERE id = v_att.id;
  RETURN jsonb_build_object('success', true, 'clock_out', now(),
                            'hours_worked', ROUND(EXTRACT(EPOCH FROM (now() - v_att.clock_in)) / 3600.0, 2));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_kiosk_staff()
RETURNS TABLE(id uuid, name text, name_th text, avatar_url text, scheduled_start_time time, face_descriptor jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']) s WHERE s IS NOT NULL) THEN
    RAISE EXCEPTION 'Only signed-in staff of a shop can open the kiosk' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, s.name, s.name_th, s.avatar_url, s.scheduled_start_time, s.face_descriptor
    FROM public.staff s
    WHERE s.is_active IS TRUE
      AND s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']))
    ORDER BY s.name;
END;
$$;

-- 9b) POS shifts. Start: the employee PIN is checked here with verify_employee_pin's counter and limit
--     (scope shop:<id>, 10 wrong -> 30 s doubling to 15 min); a wrong PIN is counted and returned, not
--     raised. As the POS did before: one open shift per person; shifts left open on earlier days
--     (Laos time) are closed as 0 minutes, today's first open shift is continued, other open shifts of
--     today are closed as 0 minutes. End: no PIN (as before), server time, open shifts of the caller's shop.
CREATE OR REPLACE FUNCTION public.pos_shift_start(p_shop_id uuid, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.pos_shift_end(p_shift_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shift public.employee_shifts%ROWTYPE;
BEGIN
  SELECT * INTO v_shift FROM public.employee_shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']) s WHERE s = v_shift.shop_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can end this shift' USING ERRCODE = '42501';
  END IF;
  IF v_shift.clocked_out IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'ALREADY_CLOCKED_OUT',
                              'clocked_out', v_shift.clocked_out, 'total_minutes', v_shift.total_minutes);
  END IF;
  UPDATE public.employee_shifts SET clocked_out = now() WHERE id = p_shift_id
  RETURNING * INTO v_shift;
  RETURN jsonb_build_object('success', true, 'clocked_out', v_shift.clocked_out, 'total_minutes', v_shift.total_minutes);
END;
$$;

-- 9c) POS employees' hourly rate (pay): owner only
CREATE OR REPLACE FUNCTION public.get_employee_hourly_rates(p_shop_id uuid)
RETURNS TABLE(employee_id uuid, hourly_rate numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_shop_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner']) s WHERE s = p_shop_id) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT e.id, e.hourly_rate FROM public.employees e WHERE e.shop_id = p_shop_id ORDER BY e.name, e.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_employee_hourly_rate(p_employee_id uuid, p_hourly_rate numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.employees e
                 WHERE e.id = p_employee_id AND e.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner']))) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  IF p_hourly_rate IS NOT NULL AND (p_hourly_rate < 0 OR p_hourly_rate >= 100000000) THEN
    RAISE EXCEPTION 'hourly_rate must be empty or between 0 and 99999999.99' USING ERRCODE = '22023';
  END IF;
  UPDATE public.employees SET hourly_rate = p_hourly_rate WHERE id = p_employee_id;
END;
$$;

-- 10) today's board: owner / manager / cashier of the shop; GPS + clock-in photo for owner / manager only
CREATE OR REPLACE FUNCTION public.get_staff_today_status()
RETURNS TABLE(id uuid, name text, name_th text, name_lo text, role text, photo_url text, clock_in timestamp with time zone, clock_out timestamp with time zone, today_status text, late_minutes integer, hours_worked numeric, clock_in_lat numeric, clock_in_lng numeric, clock_in_photo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']) s WHERE s IS NOT NULL) THEN
    RAISE EXCEPTION 'Only signed-in staff of a shop can read today''s attendance' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT
      s.id, s.name, s.name_th, s.name_lo, s.role,
      COALESCE(s.avatar_url, s.photo_url),
      a.clock_in,
      a.clock_out,
      COALESCE(a.status, 'absent')::text,
      COALESCE(a.late_minutes, 0),
      CASE WHEN a.clock_in IS NOT NULL AND a.clock_out IS NOT NULL
           THEN ROUND(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0, 2) END,
      CASE WHEN m.show_gps THEN a.clock_in_lat END,
      CASE WHEN m.show_gps THEN a.clock_in_lng END,
      CASE WHEN m.show_gps THEN a.clock_in_photo END
    FROM public.staff s
    CROSS JOIN LATERAL (SELECT s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager'])) AS show_gps) m
    LEFT JOIN public.attendance a ON a.staff_id = s.id AND a.date = v_today
    WHERE s.is_active IS TRUE
      AND s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier']))
    ORDER BY
      CASE COALESCE(a.status, 'absent') WHEN 'present' THEN 1 WHEN 'late' THEN 2 WHEN 'leave' THEN 3 WHEN 'absent' THEN 4 ELSE 5 END,
      s.name;
END;
$$;

-- 11) back office figures: owner / manager of the staff's shop
CREATE OR REPLACE FUNCTION public.get_staff_analytics()
RETURNS TABLE(staff_id uuid, name text, role text, photo_url text, rating numeric, days_present integer, punctuality_pct numeric, total_hours numeric, total_orders integer, total_sales numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_since date := (now() AT TIME ZONE 'Asia/Vientiane')::date - 29;
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager']) s WHERE s IS NOT NULL) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner or manager' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH att AS (
      SELECT
        a.staff_id,
        COUNT(*) FILTER (WHERE a.status IN ('present', 'late'))::integer AS days_present,
        COUNT(*) FILTER (WHERE a.status = 'present')::integer          AS days_on_time,
        ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0)
          FILTER (WHERE a.clock_out IS NOT NULL), 0)::numeric, 2)       AS total_hours
      FROM public.attendance a
      WHERE a.date BETWEEN v_since AND v_today
      GROUP BY a.staff_id
    ),
    sales AS (
      SELECT
        o.staff_id,
        COUNT(DISTINCT o.id)::integer                    AS total_orders,
        ROUND(COALESCE(SUM(o.total_lak), 0)::numeric, 0) AS total_sales
      FROM public.orders o
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today
      GROUP BY o.staff_id
    )
    SELECT
      s.id,
      s.name,
      s.role,
      COALESCE(s.avatar_url, s.photo_url),
      COALESCE(s.rating, 5.0),
      COALESCE(att.days_present, 0),
      ROUND(CASE WHEN COALESCE(att.days_present, 0) > 0
                 THEN att.days_on_time::numeric / att.days_present * 100 ELSE 100 END, 1),
      COALESCE(att.total_hours, 0),
      COALESCE(sales.total_orders, 0),
      COALESCE(sales.total_sales, 0)
    FROM public.staff s
    LEFT JOIN att   ON att.staff_id   = s.id
    LEFT JOIN sales ON sales.staff_id = s.id
    WHERE s.is_active = TRUE
      AND s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager']))
    ORDER BY COALESCE(att.days_present, 0) DESC, s.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_staff_performance(p_staff_id uuid, p_days integer DEFAULT 30)
RETURNS TABLE(days_checked integer, days_present integer, days_on_time integer, days_late integer, total_hours numeric, punctuality_pct numeric, avg_late_min numeric, total_orders integer, total_sales numeric, orders_per_hour numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_since date := (now() AT TIME ZONE 'Asia/Vientiane')::date - p_days + 1;
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner or manager' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH att AS (
      SELECT
        COUNT(*) FILTER (WHERE a.status IN ('present', 'late'))::integer AS days_present,
        COUNT(*) FILTER (WHERE a.status = 'present')::integer          AS days_on_time,
        COUNT(*) FILTER (WHERE a.status = 'late')::integer             AS days_late,
        COALESCE(SUM(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0)
          FILTER (WHERE a.clock_out IS NOT NULL), 0)::numeric           AS total_hours,
        COALESCE(AVG(a.late_minutes) FILTER (WHERE a.status = 'late'), 0)::numeric AS avg_late_min
      FROM public.attendance a
      WHERE a.staff_id = p_staff_id AND a.date BETWEEN v_since AND v_today
    ),
    sales AS (
      SELECT
        COUNT(DISTINCT o.id)::integer          AS total_orders,
        COALESCE(SUM(o.total_lak), 0)::numeric AS total_sales
      FROM public.orders o
      WHERE o.staff_id = p_staff_id AND o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::date BETWEEN v_since AND v_today
    )
    SELECT
      p_days,
      att.days_present,
      att.days_on_time,
      att.days_late,
      ROUND(att.total_hours, 2),
      ROUND(CASE WHEN att.days_present > 0
                 THEN att.days_on_time::numeric / att.days_present * 100 ELSE 100 END, 1),
      ROUND(att.avg_late_min, 1),
      sales.total_orders,
      ROUND(sales.total_sales, 0),
      ROUND(CASE WHEN att.total_hours > 0
                 THEN sales.total_orders::numeric / att.total_hours ELSE 0 END, 2)
    FROM att, sales;
END;
$$;

-- 12) staff list for the back office: owner / manager of the shop; HR columns (phone, salary, pay type,
--     hourly rate, hours per day, notes) only for the owner, NULL for a manager
CREATE OR REPLACE FUNCTION public.get_all_staff()
RETURNS TABLE(id uuid, name text, name_th text, name_lo text, role text, phone text, photo_url text, is_active boolean, salary numeric, salary_type text, hourly_rate_lak numeric, hours_per_day numeric, scheduled_start_time time without time zone, start_date date, skills text[], notes text, rating numeric, created_at timestamp with time zone)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner', 'manager']) s WHERE s IS NOT NULL) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner or manager' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT
      s.id, s.name, s.name_th, s.name_lo, s.role,
      CASE WHEN m.is_owner THEN s.phone END,
      COALESCE(s.avatar_url, s.photo_url), s.is_active,
      CASE WHEN m.is_owner THEN s.salary END,
      CASE WHEN m.is_owner THEN s.salary_type END,
      CASE WHEN m.is_owner THEN s.hourly_rate_lak END,
      CASE WHEN m.is_owner THEN s.hours_per_day END,
      s.scheduled_start_time,
      s.start_date, s.skills,
      CASE WHEN m.is_owner THEN s.notes END,
      COALESCE(s.rating, 5.0),
      s.created_at
    FROM public.staff s
    CROSS JOIN LATERAL (SELECT s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner'])) AS is_owner) m
    WHERE s.shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager']))
    ORDER BY s.is_active DESC, s.name;
END;
$$;

-- 12b) the private columns get_all_staff does not return (id card, address, emergency contact): owner only
CREATE OR REPLACE FUNCTION public.get_staff_private(p_staff_id uuid)
RETURNS TABLE(id_card_number text, address text, address_th text, address_lo text, emergency_contact text, emergency_phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'not allowed: sign in as the shop owner' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT s.id_card_number, s.address, s.address_th, s.address_lo, s.emergency_contact, s.emergency_phone
               FROM public.staff s WHERE s.id = p_staff_id;
END;
$$;

-- 13) face photo ("ถ่ายรูปหน้า"): owner / manager; only avatar_url + face_descriptor
CREATE OR REPLACE FUNCTION public.set_staff_face(p_staff_id uuid, p_avatar_url text, p_face_descriptor jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'Only the owner or a manager of this shop can register a face' USING ERRCODE = '42501';
  END IF;
  IF p_avatar_url IS NULL OR char_length(p_avatar_url) > 2048
     OR p_avatar_url !~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/staff-photos/avatars/' || p_staff_id::text || '_[A-Za-z0-9._-]+$') THEN
    RAISE EXCEPTION 'avatar_url must be this staff member''s staff-photos avatars link' USING ERRCODE = '22023';
  END IF;
  IF p_face_descriptor IS NULL OR jsonb_typeof(p_face_descriptor) <> 'array' OR jsonb_array_length(p_face_descriptor) <> 128
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_face_descriptor) e WHERE jsonb_typeof(e) <> 'number') THEN
    RAISE EXCEPTION 'face_descriptor must be 128 numbers' USING ERRCODE = '22023';
  END IF;
  UPDATE public.staff SET avatar_url = p_avatar_url, face_descriptor = p_face_descriptor WHERE id = p_staff_id;
END;
$$;

-- 14) approve / reject leave: owner any staff, manager cashiers only and only leave starting today or
--     later (a past day would turn an absence into paid leave); pending requests only.
--     Approving writes the leave days into attendance (owner decision 2026-11-18): a missing day is
--     added as leave, an 'absent' day without a clock-in becomes leave, any other existing day is kept
--     and returned in "kept".
CREATE OR REPLACE FUNCTION public.decide_leave_request(p_leave_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lv   public.leave_requests%ROWTYPE;
  v_kept jsonb;
BEGIN
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'p_approve must be true or false' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_lv FROM public.leave_requests WHERE id = p_leave_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave request not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.my_managed_staff_ids() x WHERE x = v_lv.staff_id) THEN
    RAISE EXCEPTION 'Only the owner, or a manager for a cashier, can decide this leave' USING ERRCODE = '42501';
  END IF;
  -- past days change attendance (pay): owner only
  IF v_lv.start_date < (now() AT TIME ZONE 'Asia/Vientiane')::date
     AND NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner']) x WHERE x = v_lv.staff_id) THEN
    RAISE EXCEPTION 'Only the owner can decide leave that starts before today' USING ERRCODE = '42501';
  END IF;
  IF v_lv.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Leave request is no longer pending (%)', v_lv.status USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.leave_requests SET status = 'rejected' WHERE id = p_leave_id;
    RETURN jsonb_build_object('status', 'rejected', 'kept', '[]'::jsonb);
  END IF;

  -- a mistyped year would write months of paid leave into attendance; such a request can still be rejected
  -- (end before start is already refused by leave_requests_range_chk)
  IF v_lv.end_date - v_lv.start_date >= 60 THEN
    RAISE EXCEPTION 'Leave longer than 60 days cannot be approved (% to %)', v_lv.start_date, v_lv.end_date
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.leave_requests SET status = 'approved' WHERE id = p_leave_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('date', a.date, 'status', a.status, 'has_clock_in', a.clock_in IS NOT NULL) ORDER BY a.date), '[]'::jsonb)
    INTO v_kept
  FROM public.attendance a
  WHERE a.staff_id = v_lv.staff_id AND a.date BETWEEN v_lv.start_date AND v_lv.end_date
    AND a.status IS DISTINCT FROM 'leave'
    AND NOT (a.clock_in IS NULL AND a.status = 'absent');
  UPDATE public.attendance SET status = 'leave', leave_type = v_lv.leave_type
  WHERE staff_id = v_lv.staff_id AND date BETWEEN v_lv.start_date AND v_lv.end_date
    AND clock_in IS NULL AND status = 'absent';
  INSERT INTO public.attendance (staff_id, date, status, leave_type)
  SELECT v_lv.staff_id, d::date, 'leave', v_lv.leave_type
  FROM generate_series(v_lv.start_date, v_lv.end_date, interval '1 day') d
  ON CONFLICT (staff_id, date) DO NOTHING;
  RETURN jsonb_build_object('status', 'approved', 'kept', v_kept);
END;
$$;

-- 15) who may call what (Supabase gives new functions to anon by default, so revoke explicitly)
REVOKE ALL ON FUNCTION public.my_staff_ids(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_managed_staff_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_photo_path_ok(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_staff_pin(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clock_out_with_pin(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_kiosk_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_staff_today_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_staff_analytics() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_staff_performance(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_all_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_staff_face(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_staff_private(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_leave_request(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pos_shift_start(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pos_shift_end(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_employee_hourly_rates(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_employee_hourly_rate(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_staff_ids(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_managed_staff_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_photo_path_ok(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_staff_pin(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_out_with_pin(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_kiosk_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_today_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_analytics() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_performance(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_all_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_staff_face(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_private(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_leave_request(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_shift_start(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_shift_end(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_employee_hourly_rates(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_employee_hourly_rate(uuid, numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.staff_pin_check(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clock_in(uuid, numeric, numeric, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compute_performance_score(uuid, date, date, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_staff_active(uuid) FROM PUBLIC, anon, authenticated;
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/082_staff_data_shop_members_only.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM 'a71cae5270755cc7b7e703c6c2c744ca' THEN
    RAISE EXCEPTION '082 TEST: the embedded 082 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  -- throw-away sign-ins (no password, nobody can log in with them), shop, employees (the real-shop ones
  -- get their staff row from trigger employees_sync_staff, as in the app)
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_own,   'authenticated', 'authenticated', '__082own@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,   'authenticated', 'authenticated', '__082mgr@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,  'authenticated', 'authenticated', '__082cash@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_view,  'authenticated', 'authenticated', '__082view@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_off,   'authenticated', 'authenticated', '__082off@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_other, 'authenticated', 'authenticated', '__082other@test.invalid', now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_none,  'authenticated', 'authenticated', '__082none@test.invalid',  now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__082-' || c_own, '__082 other shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (c_real,  c_own,   '__082own@test.invalid',   'owner',   true),
    (c_real,  c_mgr,   '__082mgr@test.invalid',   'manager', true),
    (c_real,  c_cash,  '__082cash@test.invalid',  'cashier', true),
    (c_real,  c_view,  '__082view@test.invalid',  'viewer',  true),
    (c_real,  c_off,   '__082off@test.invalid',   'manager', false),
    (v_shop2, c_other, '__082other@test.invalid', 'owner',   true),
    (NULL,    c_none,  '__082none@test.invalid',  'owner',   true);
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__082 cashier', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_cash;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__082 manager', extensions.crypt('5678', extensions.gen_salt('bf', 4)), 'manager', true) RETURNING id INTO e_mgr;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (v_shop2, '__082 other', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_oth;
  SELECT id INTO s_cash FROM public.staff WHERE employee_id = e_cash;
  SELECT id INTO s_mgr FROM public.staff WHERE employee_id = e_mgr;
  INSERT INTO public.staff (name, role, is_active, shop_id, employee_id) VALUES ('__082 other', 'cashier', true, v_shop2, e_oth) RETURNING id INTO s_oth;
  FOR v_n IN 0..60 LOOP
    v_pin := lpad(((7319 + v_n * 137) % 10000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.shop_id = c_real AND e.pin_hash = extensions.crypt(v_pin, e.pin_hash));
  END LOOP;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__082 pos', extensions.crypt(v_pin, extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_pos;
  SELECT id INTO s_pos FROM public.staff WHERE employee_id = e_pos;
  v_tests := ARRAY[s_cash, s_mgr, s_oth, s_pos];
  UPDATE public.staff SET salary = 1234567, salary_type = 'monthly', phone = '__082p' || s_cash, id_card_number = '__082id',
         address = '__082addr', emergency_contact = '__082em', notes = '__082note', face_descriptor = v_desc,
         scheduled_start_time = ((now() AT TIME ZONE 'Asia/Vientiane') - interval '30 minutes')::time
  WHERE id = s_cash;

  -- T1 structure and grants
  report := report || CASE WHEN s_cash IS NOT NULL AND s_mgr IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                        AND tablename IN ('staff', 'staff_schedules', 'attendance', 'leave_requests', 'employee_shifts')
                        AND ('anon' = ANY (roles) OR 'public' = ANY (roles) OR COALESCE(qual, '') || COALESCE(with_check, '') LIKE '%get_my_role%'))
      AND (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.staff'::regclass, 'public.staff_schedules'::regclass,
             'public.attendance'::regclass, 'public.leave_requests'::regclass, 'public.employee_shifts'::regclass))
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public.staff', 'public.staff_schedules', 'public.attendance', 'public.leave_requests', 'public.employee_shifts']) t
                      WHERE has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                         OR has_any_column_privilege('anon', t, 'SELECT,INSERT,UPDATE,REFERENCES')
                         OR has_table_privilege('authenticated', t, 'TRUNCATE,REFERENCES,TRIGGER'))
      AND NOT has_table_privilege('authenticated', 'public.staff', 'INSERT,DELETE')
      AND NOT has_any_column_privilege('authenticated', 'public.staff', 'INSERT')
      AND (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid = 'public.staff'::regclass AND attnum > 0 AND NOT attisdropped
             AND has_column_privilege('authenticated', 'public.staff', attname, 'SELECT'))
          = ARRAY['avatar_url', 'created_at', 'employee_id', 'id', 'is_active', 'name', 'name_lo', 'name_th', 'photo_url', 'role', 'scheduled_start_time', 'shop_id']
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['id', 'name', 'is_active', 'created_at', 'shop_id', 'employee_id', 'pin_code', 'pin_hash', 'performance_score']) c
                      WHERE has_column_privilege('authenticated', 'public.staff', c, 'UPDATE'))
      AND has_column_privilege('authenticated', 'public.staff', 'salary', 'UPDATE')
      AND (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY[CASE WHEN p.proname IN ('staff_pin_check', 'verify_staff_pin', 'pos_shift_start') THEN 'search_path=public, extensions, pg_temp' ELSE 'search_path=public, pg_temp' END]
                           AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                           AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = (p.proname <> 'staff_pin_check'))
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('my_staff_ids', 'my_managed_staff_ids', 'staff_photo_path_ok',
             'staff_pin_check', 'verify_staff_pin', 'clock_in_with_pin', 'clock_out_with_pin', 'get_kiosk_staff', 'get_staff_today_status',
             'get_staff_analytics', 'get_staff_performance', 'get_all_staff', 'get_staff_private', 'set_staff_face', 'decide_leave_request',
             'pos_shift_start', 'pos_shift_end', 'get_employee_hourly_rates', 'set_employee_hourly_rate'))
      AND (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('my_staff_ids', 'my_managed_staff_ids', 'staff_photo_path_ok',
             'staff_pin_check', 'verify_staff_pin', 'clock_in_with_pin', 'clock_out_with_pin', 'get_kiosk_staff', 'get_staff_today_status',
             'get_staff_analytics', 'get_staff_performance', 'get_all_staff', 'get_staff_private', 'set_staff_face', 'decide_leave_request',
             'pos_shift_start', 'pos_shift_end', 'get_employee_hourly_rates', 'set_employee_hourly_rate')) = 19
      AND pg_get_function_result('public.verify_staff_pin(uuid,text)'::regprocedure) = 'jsonb'
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE']) x WHERE has_column_privilege('authenticated', 'public.employees', 'hourly_rate', x))
      AND has_column_privilege('authenticated', 'public.employees', 'name', 'SELECT,INSERT,UPDATE')
      AND has_column_privilege('authenticated', 'public.employees', 'pin_hash', 'INSERT,UPDATE')
      AND has_table_privilege('authenticated', 'public.employees', 'DELETE')
      AND (SELECT string_agg(policyname || ':' || cmd, ',' ORDER BY policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'employee_shifts')
          = 'shifts_member_select:SELECT,shifts_owner_delete:DELETE,shifts_owner_insert:INSERT,shifts_owner_update:UPDATE'
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public.clock_in(uuid,numeric,numeric,text,numeric)', 'public.compute_performance_score(uuid,date,date,boolean)',
                                                 'public.toggle_staff_active(uuid)']) f
                      WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE'))
      AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'staff_photos_no_anon'
                    AND permissive = 'RESTRICTIVE' AND roles = '{anon}' AND cmd = 'ALL')
      AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'anon: % staff photos')
    THEN E'\nPASS T1 no anon / get_my_role policy, RLS on, anon has no table or column right on the 5 tables, signed-in users read 12 non-HR staff columns only and cannot insert / delete staff or change id / name / shop / employee / PIN columns; employees.hourly_rate: no signed-in read / write on the table (other employee rights kept); POS shifts: only owner policies for insert / update / delete; verify_staff_pin returns jsonb; 19 functions definer + search_path, anon none, staff_pin_check internal; old clock_in, compute_performance_score, toggle_staff_active nobody; staff-photos restrictive anon policy'
    ELSE E'\nFAIL T1 structure / grants' END;

  -- T2 anon reads nothing
  v_log := '';
  FOREACH v_r IN ARRAY ARRAY['staff', 'staff_schedules', 'attendance', 'leave_requests', 'employee_shifts'] LOOP
    v_log := v_log || pg_temp.t_exp(NULL, 'SELECT count(*) FROM public.' || v_r, 'E42501:permission denied%');
  END LOOP;
  report := report || CASE WHEN v_log = '' THEN E'\nPASS T2 anon reading staff, staff_schedules, attendance, leave_requests, employee_shifts: permission denied'
    ELSE E'\nFAIL T2' || v_log END;

  -- T3 anon writes nothing
  v_log := pg_temp.t_exp(NULL, 'INSERT INTO public.staff (name) VALUES (''__082x'')', 'E42501:%')
        || pg_temp.t_exp(NULL, format('UPDATE public.staff SET salary = 1 WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('DELETE FROM public.staff WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('INSERT INTO public.attendance (staff_id, date) VALUES (%L, %L)', s_cash, v_today), 'E42501:%')
        || pg_temp.t_exp(NULL, format('UPDATE public.attendance SET note = ''x'' WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('DELETE FROM public.attendance WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('INSERT INTO public.leave_requests (staff_id, start_date, end_date, status) VALUES (%L, %L, %L, ''pending'')', s_cash, v_today, v_today), 'E42501:%')
        || pg_temp.t_exp(NULL, format('UPDATE public.leave_requests SET status = ''approved'' WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('DELETE FROM public.leave_requests WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''morning'')', s_cash, v_today), 'E42501:%')
        || pg_temp.t_exp(NULL, format('UPDATE public.staff_schedules SET shift = ''evening'' WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('DELETE FROM public.staff_schedules WHERE staff_id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('UPDATE public.employee_shifts SET clocked_out = now() WHERE employee_id = %L', e_cash), 'E42501:%')
        || pg_temp.t_exp(NULL, format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'E42501:%');
  report := report || CASE WHEN v_log = '' AND (SELECT salary FROM public.staff WHERE id = s_cash) = 1234567
    THEN E'\nPASS T3 anon insert / update / delete on all 5 tables: 15 of 15 refused'
    ELSE E'\nFAIL T3' || v_log END;

  -- T4 anon cannot call any staff function (GPS / photos, analytics, PIN, clock, HR)
  v_log := '';
  FOREACH v_r IN ARRAY ARRAY[
      format('SELECT public.verify_staff_pin(%L, ''1234'')', s_cash),
      format('SELECT public.clock_in_with_pin(%L, ''1234'')', s_cash),
      format('SELECT public.clock_out_with_pin(%L, ''1234'')', s_cash),
      format('SELECT public.clock_in(%L)', s_cash),
      'SELECT count(*) FROM public.get_staff_today_status()',
      'SELECT count(*) FROM public.get_staff_analytics()',
      format('SELECT count(*) FROM public.get_staff_performance(%L, 30)', s_cash),
      'SELECT count(*) FROM public.get_kiosk_staff()',
      'SELECT count(*) FROM public.get_all_staff()',
      format('SELECT count(*) FROM public.get_staff_private(%L)', s_cash),
      format('SELECT public.set_staff_face(%L, ''x'', ''[]'')', s_cash),
      format('SELECT public.decide_leave_request(%L, true)', gen_random_uuid()),
      format('SELECT public.compute_performance_score(%L, %L, %L, false)', s_cash, v_today, v_today),
      format('SELECT public.toggle_staff_active(%L)', s_cash),
      format('SELECT count(*) FROM public.my_staff_ids(''{owner}'')'),
      format('SELECT count(*) FROM public.my_managed_staff_ids()'),
      format('SELECT public.staff_photo_path_ok(''x'')'),
      format('SELECT ok FROM public.staff_pin_check(%L, ''1234'')', s_cash),
      format('SELECT public.pos_shift_start(%L, ''1234'')', c_real),
      format('SELECT public.pos_shift_end(%L)', gen_random_uuid()),
      format('SELECT count(*) FROM public.get_employee_hourly_rates(%L)', c_real),
      format('SELECT public.set_employee_hourly_rate(%L, 1)', e_cash)] LOOP
    v_log := v_log || pg_temp.t_exp(NULL, v_r, 'E42501:permission denied for function%');
  END LOOP;
  report := report || CASE WHEN v_log = '' AND NOT EXISTS (SELECT 1 FROM public.pin_attempts WHERE scope IN ('staff:' || s_cash, 'shop:' || c_real) AND fail_count > 0 AND updated_at >= now())
    THEN E'\nPASS T4 anon: all 22 staff functions refused (today status with GPS / photos, analytics, performance, kiosk list, HR list, private HR, PIN, clock in / out, face, leave, POS shift start / end, hourly rates, helpers); no PIN attempt counted'
    ELSE E'\nFAIL T4' || v_log END;

  -- T5 wrong PINs count against the 047 limit, shared by verify_staff_pin and the clock RPCs:
  --    3 wrong (clock in) + 2 wrong (verify) = 5 -> the 5th answer says locked 60 s; then even the right PIN
  --    is refused with the seconds
  v_log := pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0002'', 17.9, 102.6, ''p'', 5) t(r)', s_cash), 'ok:false/PIN_WRONG/0')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0003'') t(r)', s_cash), 'ok:PIN_WRONG/0')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0004'') t(r)', s_cash), 'ok:PIN_WRONG/0')
        || pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''0000'')::text', s_cash), 'ok:{"ok": false, "locked_seconds": 0}')
        || pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''0001'')::text', s_cash), 'ok:{"ok": false, "locked_seconds": 60}');
  v_r := pg_temp.t_run(c_cash, format('SELECT public.clock_in_with_pin(%L, ''1234'')', s_cash));
  v_ok := v_r ~ '^EP0001:PIN_LOCKED:[0-9]+$' AND split_part(v_r, ':', 3)::int BETWEEN 1 AND 60;
  IF NOT v_ok THEN v_log := v_log || ' [right PIN while locked => ' || v_r || ']'; END IF;
  v_log := v_log
        || pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''1234'')', s_cash), 'EP0001:PIN_LOCKED:%')
        || pg_temp.t_exp(c_cash, format('SELECT public.clock_out_with_pin(%L, ''1234'')', s_cash), 'EP0001:PIN_LOCKED:%');
  report := report || CASE WHEN v_log = ''
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_cash)
      AND (SELECT fail_count = 5 AND locked_until > now() FROM public.pin_attempts WHERE scope = 'staff:' || s_cash)
    THEN E'\nPASS T5 cashier: wrong PIN refused and counted (3 via clock_in_with_pin PIN_WRONG locked_seconds 0, then verify_staff_pin {ok:false} with locked_seconds 0 and 60 on the attempt that locks); then the right PIN is refused: PIN_LOCKED, DETAIL ' || split_part(v_r, ':', 3) || ' s (clock in, verify, clock out); nothing written'
    ELSE E'\nFAIL T5' || v_log END;

  -- T6 after the lock ends: one more wrong PIN locks 120 s (047 doubling kept); after that the right PIN
  --    clocks in (late minutes from the Laos schedule), resets the counter; a second clock-in is refused
  UPDATE public.pin_attempts SET locked_until = now() - interval '1 second' WHERE scope = 'staff:' || s_cash;
  v_log := pg_temp.t_exp(c_cash, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''9999'') t(r)', s_cash), 'ok:PIN_WRONG/120');
  UPDATE public.pin_attempts SET locked_until = now() - interval '1 second' WHERE scope = 'staff:' || s_cash;
  v_late := CASE WHEN (now() AT TIME ZONE 'Asia/Vientiane')::time >= '00:30' THEN 30 ELSE 0 END;
  INSERT INTO public.attendance (staff_id, date, status, leave_type) VALUES (s_cash, v_today, 'leave', 'sick') ON CONFLICT (staff_id, date) DO NOTHING;
  v_log := v_log
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''late_minutes'') || ''/'' || (r->>''is_late'') FROM public.clock_in_with_pin(%L, ''1234'', 17.9, 102.6, ''https://x/attendance/in.jpg'', 12) t(r)', s_cash),
                         'ok:true/' || v_late || '/' || (v_late > 0)::text)
        || pg_temp.t_exp(c_cash, format('SELECT r->>''error'' FROM public.clock_in_with_pin(%L, ''1234'') t(r)', s_cash), 'ok:ALREADY_CLOCKED_IN');
  report := report || CASE WHEN v_log = ''
      AND NOT EXISTS (SELECT 1 FROM public.pin_attempts WHERE scope = 'staff:' || s_cash)
      AND (SELECT count(*) FROM public.attendance WHERE staff_id = s_cash AND date = v_today AND clock_in = now() AND clock_in_lat = 17.9
             AND clock_in_photo = 'https://x/attendance/in.jpg' AND distance_meters = 12 AND late_minutes = v_late AND leave_type IS NULL
             AND status = CASE WHEN v_late > 0 THEN 'late' ELSE 'present' END) = 1
    THEN E'\nPASS T6 next wrong PIN after the lock: locked 120 s (doubling kept); right PIN clocks in on a day marked leave (leave type cleared; GPS, photo, distance stored; late ' || v_late || ' min from a schedule 30 min ago, Laos time); counter reset; second clock-in ALREADY_CLOCKED_IN'
    ELSE E'\nFAIL T6' || v_log END;

  -- T7 clock out: wrong PIN refused, right PIN closes the day once; no clock-in today -> NOT_CLOCKED_IN
  v_log := pg_temp.t_exp(c_cash, format('SELECT r->>''error'' FROM public.clock_out_with_pin(%L, ''0000'') t(r)', s_cash), 'ok:PIN_WRONG')
        || CASE WHEN (SELECT clock_out FROM public.attendance WHERE staff_id = s_cash AND date = v_today) IS NULL THEN '' ELSE ' [wrong PIN closed the day]' END
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''hours_worked'') FROM public.clock_out_with_pin(%L, ''1234'', ''https://x/attendance/out.jpg'') t(r)', s_cash), 'ok:true/0.00')
        || pg_temp.t_exp(c_cash, format('SELECT r->>''error'' FROM public.clock_out_with_pin(%L, ''1234'') t(r)', s_cash), 'ok:ALREADY_CLOCKED_OUT')
        || pg_temp.t_exp(c_cash, format('SELECT r->>''error'' FROM public.clock_out_with_pin(%L, ''5678'') t(r)', s_mgr), 'ok:NOT_CLOCKED_IN');
  report := report || CASE WHEN v_log = ''
      AND (SELECT clock_out = now() AND clock_out_photo = 'https://x/attendance/out.jpg' FROM public.attendance WHERE staff_id = s_cash AND date = v_today)
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_mgr)
    THEN E'\nPASS T7 clock out: wrong PIN PIN_WRONG (day stays open); right PIN closes it with the photo; again ALREADY_CLOCKED_OUT; staff without a clock-in NOT_CLOCKED_IN'
    ELSE E'\nFAIL T7' || v_log END;

  -- T8 other shop's staff, other shop's owner, non-member, switched-off manager, viewer, unknown staff: refused
  v_log := pg_temp.t_exp(c_cash,  format('SELECT public.clock_in_with_pin(%L, ''1234'')', s_oth), 'E42501:Only staff of this shop%')
        || pg_temp.t_exp(c_cash,  format('SELECT public.verify_staff_pin(%L, ''1234'')', s_oth), 'E42501:%')
        || pg_temp.t_exp(c_cash,  format('SELECT public.clock_in_with_pin(%L, ''1234'')', gen_random_uuid()), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.clock_in_with_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.verify_staff_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.clock_out_with_pin(%L, ''1234'')', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_none,  format('SELECT public.clock_in_with_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_none,  format('SELECT public.verify_staff_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_none,  'SELECT count(*) FROM public.get_kiosk_staff()', 'E42501:%')
        || pg_temp.t_exp(c_none,  'SELECT count(*) FROM public.get_staff_today_status()', 'E42501:%')
        || pg_temp.t_exp(c_off,   format('SELECT public.clock_in_with_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_off,   'SELECT count(*) FROM public.get_kiosk_staff()', 'E42501:%')
        || pg_temp.t_exp(c_view,  format('SELECT public.clock_in_with_pin(%L, ''5678'')', s_mgr), 'E42501:%')
        || pg_temp.t_exp(c_view,  'SELECT count(*) FROM public.get_kiosk_staff()', 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT r->>''success'' FROM public.clock_in_with_pin(%L, ''1234'') t(r)', s_oth), 'ok:true');
  report := report || CASE WHEN v_log = ''
      AND NOT EXISTS (SELECT 1 FROM public.pin_attempts WHERE scope IN ('staff:' || s_mgr, 'staff:' || s_cash))
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_mgr)
    THEN E'\nPASS T8 refused before any PIN check (no attempt counted): cashier -> other shop''s staff or unknown id; other shop''s owner, non-member, switched-off manager, viewer -> real shop; the other shop''s owner clocks in its own staff'
    ELSE E'\nFAIL T8' || v_log END;

  -- T9 cashier (shop device): kiosk list with face data, today's board without GPS / photo; no HR, no staff table,
  --    no attendance table, no back-office figures
  v_log := pg_temp.t_exp(c_cash, format('SELECT string_agg(name, '','' ORDER BY name) FROM public.get_kiosk_staff() WHERE id IN (%L, %L, %L)', s_cash, s_mgr, s_oth), 'ok:__082 cashier,__082 manager')
        || pg_temp.t_exp(c_cash, format('SELECT jsonb_array_length(face_descriptor) FROM public.get_kiosk_staff() WHERE id = %L', s_cash), 'ok:128')
        || pg_temp.t_exp(c_mgr,  format('SELECT jsonb_array_length(face_descriptor) FROM public.get_kiosk_staff() WHERE id = %L', s_cash), 'ok:128')
        || pg_temp.t_exp(c_cash, format('SELECT (clock_in IS NOT NULL AND clock_out IS NOT NULL AND clock_in_lat IS NULL AND clock_in_lng IS NULL AND clock_in_photo IS NULL)::text FROM public.get_staff_today_status() WHERE id = %L', s_cash), 'ok:true')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.get_staff_today_status() WHERE id = %L', s_oth), 'ok:0')
        || pg_temp.t_exp(c_mgr,  format('SELECT (clock_in_lat = 17.9 AND clock_in_photo IS NOT NULL)::text FROM public.get_staff_today_status() WHERE id = %L', s_cash), 'ok:true')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.staff WHERE id IN (%L, %L)', s_cash, s_mgr), 'ok:0')
        || pg_temp.t_exp(c_cash, format('SELECT salary FROM public.staff WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.attendance WHERE staff_id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM public.get_all_staff()', 'E42501:%')
        || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM public.get_staff_analytics()', 'E42501:%')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.get_staff_performance(%L, 30)', s_cash), 'E42501:%');
  report := report || CASE WHEN v_log = ''
    THEN E'\nPASS T9 cashier: kiosk list = own shop''s active staff with face data (128; manager gets the same list); today''s board without GPS / photo (manager sees them); staff table 0 rows, salary column denied, attendance 0 rows; HR list, analytics, performance refused'
    ELSE E'\nFAIL T9' || v_log END;

  -- T10 manager: no salary / HR columns (table denied, HR list NULL), cannot change staff rows
  v_log := '';
  FOREACH v_r IN ARRAY ARRAY['salary', 'salary_type', 'hourly_rate_lak', 'phone', 'id_card_number', 'address', 'emergency_contact', 'emergency_phone', 'face_descriptor', 'notes', 'pin_hash'] LOOP
    v_log := v_log || pg_temp.t_exp(c_mgr, format('SELECT %I::text FROM public.staff WHERE id = %L', v_r, s_cash), 'E42501:permission denied%');
  END LOOP;
  v_log := v_log
        || pg_temp.t_exp(c_mgr, format('SELECT name FROM public.staff WHERE id = %L', s_cash), 'ok:__082 cashier')
        || pg_temp.t_exp(c_mgr, format('SELECT (salary IS NULL AND salary_type IS NULL AND hourly_rate_lak IS NULL AND hours_per_day IS NULL AND phone IS NULL AND notes IS NULL)::text FROM public.get_all_staff() WHERE id = %L', s_cash), 'ok:true')
        || pg_temp.t_exp(c_mgr, format('SELECT count(*) FROM public.get_all_staff() WHERE id = %L', s_oth), 'ok:0')
        || pg_temp.t_exp(c_own, format('SELECT salary::int || ''/'' || salary_type || ''/'' || (phone IS NOT NULL) || ''/'' || notes FROM public.get_all_staff() WHERE id = %L', s_cash), 'ok:1234567/monthly/true/__082note')
        || pg_temp.t_exp(c_mgr, format('UPDATE public.staff SET salary = 1 WHERE id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_mgr, format('UPDATE public.staff SET name_th = ''x'' WHERE id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_mgr, format('UPDATE public.staff SET face_descriptor = ''[]'' WHERE id = %L', s_cash), 'ok:0');
  report := report || CASE WHEN v_log = '' AND (SELECT salary = 1234567 AND name_th IS NULL AND face_descriptor = v_desc FROM public.staff WHERE id = s_cash)
    THEN E'\nPASS T10 manager: 11 HR columns denied on the table (salary, pay, phone, id card, address, emergency, face, notes, PIN), names readable; HR list gives NULL salary / phone / notes (owner gets them); manager updates of staff rows change 0 rows'
    ELSE E'\nFAIL T10' || v_log END;

  -- T11 manager reads attendance but cannot edit it; owner can
  v_log := pg_temp.t_exp(c_mgr, format('SELECT count(*) FROM public.attendance WHERE staff_id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('INSERT INTO public.attendance (staff_id, date, status) VALUES (%L, %L, ''absent'')', s_cash, v_today + 20), 'E42501:%')
        || pg_temp.t_exp(c_mgr, format('UPDATE public.attendance SET note = ''x'', clock_in = now() - interval ''1 hour'' WHERE staff_id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_mgr, format('DELETE FROM public.attendance WHERE staff_id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_mgr, format('SELECT public.clock_in_with_pin(%L, ''5678'')->>''success''', s_mgr), 'ok:true')
        || pg_temp.t_exp(c_own, format('UPDATE public.attendance SET note = ''__082'' WHERE staff_id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_own, format('INSERT INTO public.attendance (staff_id, date, status) VALUES (%L, %L, ''absent'')', s_cash, v_today + 20), 'ok:1')
        || pg_temp.t_exp(c_own, format('DELETE FROM public.attendance WHERE staff_id = %L AND date = %L', s_cash, v_today + 20), 'ok:1')
        || pg_temp.t_exp(c_other, format('UPDATE public.attendance SET note = ''y'' WHERE staff_id = %L', s_cash), 'ok:0');
  report := report || CASE WHEN v_log = '' AND (SELECT note = '__082' AND clock_in = now() FROM public.attendance WHERE staff_id = s_cash AND date = v_today)
    THEN E'\nPASS T11 manager: reads attendance, insert refused, update / delete change 0 rows (clocks in only through the PIN RPC); owner updates / inserts / deletes; other shop''s owner 0 rows'
    ELSE E'\nFAIL T11' || v_log END;

  -- T12 schedules: manager writes cashiers' rows only; owner any; cashier / other shop nothing
  v_log := pg_temp.t_exp(c_mgr, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''morning'')', s_cash, v_today + 5), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('UPDATE public.staff_schedules SET shift = ''evening'' WHERE staff_id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('DELETE FROM public.staff_schedules WHERE staff_id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''morning'')', s_mgr, v_today + 5), 'E42501:%')
        || pg_temp.t_exp(c_own, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''morning'')', s_mgr, v_today + 5), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('SELECT count(*) FROM public.staff_schedules WHERE staff_id = %L', s_mgr), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('DELETE FROM public.staff_schedules WHERE staff_id = %L', s_mgr), 'ok:0')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.staff_schedules WHERE staff_id = %L', s_mgr), 'ok:0')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''afternoon'')', s_cash, v_today + 6), 'E42501:%')
        || pg_temp.t_exp(c_other, format('INSERT INTO public.staff_schedules (staff_id, date, shift) VALUES (%L, %L, ''afternoon'')', s_cash, v_today + 6), 'E42501:%');
  report := report || CASE WHEN v_log = '' AND (SELECT count(*) FROM public.staff_schedules WHERE staff_id = ANY (v_tests)) = 1
    THEN E'\nPASS T12 schedules: manager adds / changes / removes a cashier''s shift, refused for a manager''s row (owner adds it); cashier and other shop: no read, insert refused'
    ELSE E'\nFAIL T12' || v_log END;

  -- T13 leave: cashier adds pending only (no PIN), cannot read or decide; manager approves / rejects cashiers'
  --     leave (days written into attendance), not a manager's; owner decides any; only pending is decided
  v_d0 := v_today + 30;
  INSERT INTO public.attendance (staff_id, date, status) VALUES (s_cash, v_d0, 'absent');
  INSERT INTO public.attendance (staff_id, date, status, clock_in) VALUES (s_cash, v_d0 + 1, 'present', now());
  v_log := pg_temp.t_exp(c_cash, format('INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason, status) VALUES (%L, ''sick'', %L, %L, ''__082a'', ''pending'')', s_cash, v_d0, v_d0 + 2), 'ok:1')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason) VALUES (%L, ''personal'', %L, %L, ''__082b'')', s_cash, v_d0 + 5, v_d0 + 5), 'ok:1')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, status) VALUES (%L, ''sick'', %L, %L, ''approved'')', s_cash, v_d0, v_d0), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, status) VALUES (%L, ''sick'', %L, %L, ''pending'')', s_oth, v_d0, v_d0), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.leave_requests WHERE staff_id = %L', s_cash), 'ok:0')
        || pg_temp.t_exp(c_cash, format('UPDATE public.leave_requests SET status = ''approved'' WHERE staff_id = %L', s_cash), 'ok:0');
  SELECT id INTO lv_a FROM public.leave_requests WHERE reason = '__082a';
  SELECT id INTO lv_b FROM public.leave_requests WHERE reason = '__082b';
  INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason, status) VALUES (s_mgr, 'vacation', v_d0, v_d0, '__082c', 'pending') RETURNING id INTO lv_c;
  INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason, status) VALUES (s_cash, 'sick', v_today - 3, v_today - 2, '__082p', 'pending') RETURNING id INTO lv_p;
  INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason, status) VALUES (s_cash, 'vacation', v_d0 + 10, v_d0 + 70, '__082l', 'pending') RETURNING id INTO lv_l;
  INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date, reason, status) VALUES (s_mgr, 'vacation', v_d0 + 10, v_d0 + 69, '__082s', 'pending') RETURNING id INTO lv_60;
  v_log := v_log
        || pg_temp.t_exp(c_cash, format('SELECT public.decide_leave_request(%L, true)', lv_a), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('SELECT r::text FROM public.decide_leave_request(%L, true) t(r)', lv_a),
                         'ok:{"kept": [{"date": "' || (v_d0 + 1) || '", "status": "present", "has_clock_in": true}], "status": "approved"}')
        || pg_temp.t_exp(c_mgr,  format('SELECT public.decide_leave_request(%L, false)', lv_a), 'EP0001:Leave request is no longer pending (approved)')
        || pg_temp.t_exp(c_mgr,  format('SELECT public.decide_leave_request(%L, false)->>''status''', lv_b), 'ok:rejected')
        || pg_temp.t_exp(c_mgr,  format('SELECT public.decide_leave_request(%L, true)', lv_c), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('UPDATE public.leave_requests SET reason = ''x'' WHERE id = %L', lv_c), 'ok:0')
        || pg_temp.t_exp(c_mgr,  format('SELECT count(*) FROM public.leave_requests WHERE id IN (%L, %L, %L)', lv_a, lv_b, lv_c), 'ok:3')
        || pg_temp.t_exp(c_other, format('SELECT public.decide_leave_request(%L, true)', lv_c), 'E42501:%')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)->>''status''', lv_c), 'ok:approved')
        || pg_temp.t_exp(c_mgr,  format('SELECT public.decide_leave_request(%L, true)', lv_p), 'E42501:Only the owner can decide leave that starts before today')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)->>''status''', lv_p), 'ok:approved')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)', lv_l), 'E22023:Leave longer than 60 days cannot be approved%')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, false)->>''status''', lv_l), 'ok:rejected')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)->>''status''', lv_60), 'ok:approved')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.leave_requests (staff_id, leave_type, start_date, end_date) VALUES (%L, ''sick'', %L, %L)', s_cash, v_d0 + 9, v_d0 + 8), 'E23514:%')
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)', gen_random_uuid()), 'EP0002:%')
        || pg_temp.t_exp(c_own,  format('DELETE FROM public.leave_requests WHERE id = %L', lv_b), 'ok:1');
  report := report || CASE WHEN v_log = ''
      AND (SELECT string_agg(date - v_d0 || ':' || status || ':' || COALESCE(leave_type, '-'), ',' ORDER BY date) FROM public.attendance
             WHERE staff_id = s_cash AND date BETWEEN v_d0 AND v_d0 + 2) = '0:leave:sick,1:present:-,2:leave:sick'
      AND (SELECT status FROM public.leave_requests WHERE id = lv_a) = 'approved'
      AND (SELECT status FROM public.leave_requests WHERE id = lv_c) = 'approved'
      AND (SELECT count(*) FROM public.attendance WHERE staff_id = s_mgr AND date = v_d0 AND status = 'leave') = 1
      AND (SELECT count(*) FROM public.attendance WHERE staff_id = s_mgr AND date BETWEEN v_d0 + 10 AND v_d0 + 70 AND status = 'leave') = 60
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_cash AND date BETWEEN v_d0 + 10 AND v_d0 + 70)
    THEN E'\nPASS T13 leave: cashier adds pending (explicit or default) without PIN, ''approved'' or other shop refused, cannot read / update / decide; manager approves a cashier''s leave (absent day -> leave, day with a clock-in kept and reported, missing day added), rejects another, refused for a manager''s leave, a decided one and a cashier''s leave starting before today (owner approves that one); owner approves the manager''s; over 60 days refused 22023 (can still be rejected), exactly 60 days approved (60 leave days), end before start refused by the table; unknown id P0002'
    ELSE E'\nFAIL T13' || v_log END;

  -- T14 face photo: manager (and owner) through set_staff_face only; owner updates HR on the table but cannot read HR
  --     columns there or touch PIN / shop columns, insert or delete staff
  v_url := 'https://x.supabase.co/storage/v1/object/public/staff-photos/avatars/' || s_cash || '_1.jpg';
  v_log := pg_temp.t_exp(c_mgr, format('SELECT public.set_staff_face(%L, %L, %L)::text', s_cash, v_url, v_desc2), 'ok:')
        || pg_temp.t_exp(c_mgr, format('SELECT public.set_staff_face(%L, %L, %L)::text', s_mgr, replace(v_url, s_cash::text, s_mgr::text), v_desc), 'ok:')
        || pg_temp.t_exp(c_cash, format('SELECT public.set_staff_face(%L, %L, %L)', s_cash, v_url, v_desc), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.set_staff_face(%L, %L, %L)', s_cash, v_url, v_desc), 'E42501:%')
        || pg_temp.t_exp(c_mgr, format('SELECT public.set_staff_face(%L, %L, %L)', s_cash, v_url, v_desc_bad), 'E22023:%')
        || pg_temp.t_exp(c_mgr, format('SELECT public.set_staff_face(%L, %L, %L)', s_cash, replace(v_url, s_cash::text, s_mgr::text), v_desc), 'E22023:%')
        || pg_temp.t_exp(c_mgr, format('SELECT public.set_staff_face(%L, %L, %L)', s_cash, 'https://evil.example/?/storage/v1/object/public/staff-photos/avatars/' || s_cash || '_1.jpg', v_desc), 'E22023:%')
        || pg_temp.t_exp(c_own, format('UPDATE public.staff SET salary = 2000000, id_card_number = ''__082id2'', address = ''__082addr'', emergency_contact = ''__082em'' WHERE id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_own, format('SELECT id_card_number || ''/'' || address || ''/'' || emergency_contact FROM public.get_staff_private(%L)', s_cash), 'ok:__082id2/__082addr/__082em')
        || pg_temp.t_exp(c_mgr, format('SELECT count(*) FROM public.get_staff_private(%L)', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.get_staff_private(%L)', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT count(*) FROM public.get_staff_private(%L)', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_own, format('INSERT INTO public.employees (shop_id, name, pin_hash, role) VALUES (%L, ''__082 new'', ''x__082'', ''cashier'')', c_real), 'ok:1')
        || pg_temp.t_exp(c_own, 'UPDATE public.employees SET name = ''__082 new2'' WHERE name = ''__082 new''', 'ok:1')
        || pg_temp.t_exp(c_own, format('SELECT salary FROM public.staff WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_own, format('UPDATE public.staff SET pin_hash = ''x'' WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_own, format('UPDATE public.staff SET shop_id = %L WHERE id = %L', v_shop2, s_cash), 'E42501:%')
        || pg_temp.t_exp(c_own, 'INSERT INTO public.staff (name) VALUES (''__082y'')', 'E42501:%')
        || pg_temp.t_exp(c_own, format('DELETE FROM public.staff WHERE id = %L', s_cash), 'E42501:%')
        || pg_temp.t_exp(c_other, format('UPDATE public.staff SET salary = 1 WHERE id = %L', s_cash), 'ok:0');
  SELECT s.id INTO s_new FROM public.staff s JOIN public.employees e ON e.id = s.employee_id WHERE e.pin_hash = 'x__082';
  IF s_new IS NOT NULL THEN v_tests := v_tests || s_new; END IF;
  report := report || CASE WHEN v_log = ''
      AND (SELECT name FROM public.staff WHERE id = s_new) = '__082 new2'
      AND (SELECT face_descriptor = v_desc2 AND avatar_url = v_url AND salary = 2000000 AND id_card_number = '__082id2' AND shop_id = c_real FROM public.staff WHERE id = s_cash)
      AND (SELECT face_descriptor = v_desc FROM public.staff WHERE id = s_mgr)
    THEN E'\nPASS T14 face: manager registers face photo + data (any staff of the shop) via set_staff_face; cashier / other shop refused; bad data, another staff''s link or a foreign host refused (22023); owner reads id card / address / emergency contact via get_staff_private (manager, cashier, other shop refused); owner adds + renames a POS employee as a signed-in user and the staff row follows; owner updates salary / id card on the table, reading salary there denied (HR list instead), PIN / shop columns, insert, delete refused'
    ELSE E'\nFAIL T14' || v_log END;

  -- T15 back-office figures: owner / manager of the shop, own shop's staff only
  v_log := pg_temp.t_exp(c_own, format('SELECT count(*) FROM public.get_staff_analytics() WHERE staff_id IN (%L, %L, %L)', s_cash, s_mgr, s_oth), 'ok:2')
        || pg_temp.t_exp(c_mgr, format('SELECT count(*) FROM public.get_staff_analytics() WHERE staff_id = %L', s_cash), 'ok:1')
        || pg_temp.t_exp(c_own, format('SELECT days_present FROM public.get_staff_performance(%L, 30)', s_cash), 'ok:1')
        || pg_temp.t_exp(c_mgr, format('SELECT days_checked FROM public.get_staff_performance(%L, 7)', s_mgr), 'ok:7')
        || pg_temp.t_exp(c_own, format('SELECT count(*) FROM public.get_staff_performance(%L, 30)', s_oth), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT string_agg(staff_id::text, '','') FROM public.get_staff_analytics() WHERE staff_id IN (%L, %L, %L)', s_cash, s_mgr, s_oth), 'ok:' || s_oth)
        || pg_temp.t_exp(c_view, 'SELECT count(*) FROM public.get_staff_analytics()', 'E42501:%')
        || pg_temp.t_exp(c_off, 'SELECT count(*) FROM public.get_all_staff()', 'E42501:%');
  report := report || CASE WHEN v_log = ''
    THEN E'\nPASS T15 analytics / performance: owner and manager of the shop (own staff only); other shop''s staff refused; other shop''s owner sees only its own; viewer and switched-off manager refused'
    ELSE E'\nFAIL T15' || v_log END;

  -- T16 POS shifts (worked time = pay): only the owner edits the table; the POS opens with pos_shift_start
  --     (employee PIN checked on the server, counter shop:<id>: 10 wrong -> 30 s) and closes with pos_shift_end
  INSERT INTO public.employee_shifts (shop_id, employee_id, clocked_in) VALUES (c_real, e_pos, now() - interval '2 days') RETURNING id INTO sh_a;
  INSERT INTO public.employee_shifts (shop_id, employee_id, clocked_in) VALUES (c_real, e_pos, v_ds) RETURNING id INTO sh_b;
  INSERT INTO public.employee_shifts (shop_id, employee_id, clocked_in) VALUES (c_real, e_pos, v_ds + (now() - v_ds) / 2) RETURNING id INTO sh_c;
  v_log := pg_temp.t_exp(c_cash, format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_pos), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('UPDATE public.employee_shifts SET clocked_in = now() - interval ''9 hours'' WHERE employee_id = %L', e_pos), 'ok:0')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_pos), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('UPDATE public.employee_shifts SET clocked_out = now() + interval ''9 hours'' WHERE employee_id = %L', e_pos), 'ok:0')
        || pg_temp.t_exp(c_cash, format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:0')
        || pg_temp.t_exp(c_mgr,  format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:0')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''shift_id'') || ''/'' || (r->>''closed_open_shifts'') || ''/'' || (r#>>''{employee,name}'') || ''/'' || (r#>>''{employee,role}'') FROM public.pos_shift_start(%L, %L) t(r)', c_real, v_pin),
                         'ok:true/' || sh_b || '/2/__082 pos/cashier')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''shift_id'') || ''/'' || (r->>''closed_open_shifts'') FROM public.pos_shift_start(%L, %L) t(r)', c_real, v_pin), 'ok:' || sh_b || '/0');
  IF (SELECT clocked_out = clocked_in FROM public.employee_shifts WHERE id = sh_a) IS NOT TRUE
     OR (SELECT clocked_out = clocked_in FROM public.employee_shifts WHERE id = sh_c) IS NOT TRUE
     OR (SELECT clocked_out FROM public.employee_shifts WHERE id = sh_b) IS NOT NULL THEN
    v_log := v_log || ' [old / extra open shifts not closed as 0 minutes, or today''s first closed]';
  END IF;
  v_log := v_log
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''total_minutes'') FROM public.pos_shift_end(%L) t(r)', sh_b),
                         'ok:true/' || (EXTRACT(epoch FROM now() - v_ds)::integer / 60))
        || pg_temp.t_exp(c_cash, format('SELECT r->>''error'' FROM public.pos_shift_end(%L) t(r)', sh_b), 'ok:ALREADY_CLOCKED_OUT')
        || pg_temp.t_exp(c_other, format('SELECT public.pos_shift_end(%L)', sh_b), 'E42501:Only staff of this shop can end this shift')
        || pg_temp.t_exp(c_cash, format('SELECT public.pos_shift_end(%L)', gen_random_uuid()), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.pos_shift_start(%L, %L)', c_real, v_pin), 'E42501:Only staff of this shop can start a POS shift')
        || pg_temp.t_exp(c_view, format('SELECT public.pos_shift_start(%L, %L)', c_real, v_pin), 'E42501:%')
        || pg_temp.t_exp(c_off,  format('SELECT public.pos_shift_start(%L, %L)', c_real, v_pin), 'E42501:%')
        || pg_temp.t_exp(c_none, format('SELECT public.pos_shift_end(%L)', sh_b), 'E42501:%')
        || pg_temp.t_exp(c_none, format('SELECT public.pos_shift_start(%L, %L)', c_real, v_pin), 'E42501:%');
  v_r := pg_temp.t_run(c_mgr, format('SELECT r->>''shift_id'' FROM public.pos_shift_start(%L, %L) t(r)', c_real, v_pin));
  sh_d := CASE WHEN v_r ~ '^ok:[0-9a-f-]{36}$' THEN substr(v_r, 4)::uuid END;
  IF sh_d IS NULL OR sh_d IN (sh_a, sh_b, sh_c) THEN v_log := v_log || ' [start after end => ' || v_r || ']'; END IF;
  v_log := v_log
        || pg_temp.t_exp(c_mgr,  format('SELECT r->>''success'' FROM public.pos_shift_end(%L) t(r)', sh_d), 'ok:true');
  -- the other shop's counter: 9 wrong PINs answer locked_seconds 0, the 10th 30; then the right PIN is refused
  FOR v_n IN 1..9 LOOP
    v_log := v_log || pg_temp.t_exp(c_other, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.pos_shift_start(%L, ''0000'') t(r)', v_shop2), 'ok:PIN_WRONG/0');
  END LOOP;
  v_log := v_log
        || pg_temp.t_exp(c_other, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.pos_shift_start(%L, ''0000'') t(r)', v_shop2), 'ok:PIN_WRONG/30')
        || pg_temp.t_exp(c_other, format('SELECT public.pos_shift_start(%L, ''1234'')', v_shop2), 'EP0001:PIN_LOCKED:%')
        || pg_temp.t_exp(c_view, format('SELECT count(*) FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:4')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:4')
        || pg_temp.t_exp(c_none, format('SELECT count(*) FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:0')
        || pg_temp.t_exp(c_own,  format('UPDATE public.employee_shifts SET clocked_out = clocked_in + interval ''1 hour'' WHERE id = %L', sh_a), 'ok:1')
        || pg_temp.t_exp(c_own,  format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_pos), 'ok:1')
        || pg_temp.t_exp(c_own,  format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', v_shop2, e_oth), 'E42501:%')
        || pg_temp.t_exp(c_own,  format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_pos), 'ok:5');
  report := report || CASE WHEN v_log = ''
      AND NOT EXISTS (SELECT 1 FROM public.employee_shifts WHERE employee_id = e_pos)
      AND (SELECT fail_count = 10 AND locked_until > now() FROM public.pin_attempts WHERE scope = 'shop:' || v_shop2)
    THEN E'\nPASS T16 POS shifts: cashier / manager cannot insert, change or delete shift rows (0 rows / refused); pos_shift_start with the employee PIN continues today''s first open shift and closes 2 others (earlier day, extra) as 0 minutes, again continues it; pos_shift_end uses server time (minutes match), again ALREADY_CLOCKED_OUT; other shop / viewer / switched-off manager / non-member / unknown id refused; a new start after the end opens a new shift; 10 wrong PINs: 10th answer locked 30 s, then the right PIN PIN_LOCKED; members read; owner edits / adds / deletes'
    ELSE E'\nFAIL T16' || v_log END;

  -- T17 staff-photos: anon cannot list / upload / overwrite / delete; members add their shop's paths
  --     (kiosk: attendance/<staff>/..., read by owner / manager only; face photo: avatars/<staff>_... owner / manager only)
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('staff-photos', 'attendance/' || s_oth || '/seed__082.jpg'),
    ('staff-photos', 'attendance/' || s_cash || '/seed__082.jpg');
  v_log := pg_temp.t_exp(NULL, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''staff-photos''', 'ok:0')
        || pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/a__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(NULL, 'UPDATE storage.objects SET metadata = ''{}'' WHERE bucket_id = ''staff-photos''', 'ok:0')
        || pg_temp.t_exp(NULL, format('UPDATE storage.objects SET metadata = ''{}'' WHERE bucket_id = ''staff-photos'' AND name = %L', 'attendance/' || s_cash || '/seed__082.jpg'), 'ok:0')
        || pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/seed__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/in__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_cash, format('UPDATE storage.objects SET metadata = ''{"x": 1}'' WHERE bucket_id = ''staff-photos'' AND name = %L', 'attendance/' || s_cash || '/in__082.jpg'), 'ok:0')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/in__082.jpg'), 'E23505:%')
        || pg_temp.t_exp(c_own, format('UPDATE storage.objects SET metadata = ''{"x": 1}'' WHERE name = %L', 'attendance/' || s_cash || '/seed__082.jpg'), 'ok:0')
        || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''staff-photos'' AND name LIKE ''%\_\_082%''', 'ok:0')
        || pg_temp.t_exp(c_mgr,  'SELECT count(*) FROM storage.objects WHERE bucket_id = ''staff-photos'' AND name LIKE ''attendance/%\_\_082%''', 'ok:2')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'avatars/' || s_cash || '_c__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'avatars/' || s_cash || '_m__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_mgr,  format('UPDATE storage.objects SET metadata = ''{"x": 1}'' WHERE bucket_id = ''staff-photos'' AND name = %L', 'avatars/' || s_cash || '_m__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_oth || '/x__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/deep/x__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', ''other/x__082.jpg'')', 'E42501:%')
        || pg_temp.t_exp(c_other, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/y__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_none, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/z__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_view, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/v__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''site-assets'', ''probe__082.txt'')', 'ok:1');
  -- live storage refuses every direct delete (trigger protect_objects_delete) unless storage.allow_delete_query
  -- is 'true'; set it for this transaction so row security is what gets tested; either refusal is fine
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  v_r  := pg_temp.t_run(NULL,   'DELETE FROM storage.objects WHERE bucket_id = ''staff-photos''');
  v_r2 := pg_temp.t_run(c_cash, format('DELETE FROM storage.objects WHERE name = %L', 'attendance/' || s_cash || '/in__082.jpg'));
  v_r3 := pg_temp.t_run(c_own,  format('DELETE FROM storage.objects WHERE name = %L', 'avatars/' || s_cash || '_m__082.jpg'));
  PERFORM set_config('storage.allow_delete_query', '', true);
  IF NOT (v_r = 'ok:0' OR v_r LIKE 'E42501:Direct deletion%') THEN v_log := v_log || ' [anon delete => ' || v_r || ']'; END IF;
  IF NOT (v_r2 = 'ok:0' OR v_r2 LIKE 'E42501:Direct deletion%') THEN v_log := v_log || ' [cashier delete => ' || v_r2 || ']'; END IF;
  IF NOT (v_r3 = 'ok:0' OR v_r3 LIKE 'E42501:Direct deletion%') THEN v_log := v_log || ' [owner delete => ' || v_r3 || ']'; END IF;
  report := report || CASE WHEN v_log = '' AND (SELECT metadata FROM storage.objects WHERE name = 'avatars/' || s_cash || '_m__082.jpg') = '{"x": 1}'::jsonb
      AND (SELECT metadata FROM storage.objects WHERE name = 'attendance/' || s_cash || '/in__082.jpg') IS DISTINCT FROM '{"x": 1}'::jsonb
      AND (SELECT count(*) FROM storage.objects WHERE bucket_id = 'staff-photos' AND name LIKE '%\_\_082%') = 4
    THEN E'\nPASS T17 staff-photos: anon lists 0, upload / overwrite refused; delete by anon / cashier / owner removes nothing ('
         || CASE WHEN v_r = 'ok:0' THEN 'row security, 0 rows' ELSE 'refused by protect_delete' END
         || E'); cashier uploads a kiosk photo of its shop''s staff (plain insert) but lists none (manager lists them), cannot overwrite it (0 rows; same name again: duplicate refused; owner neither), cannot upload a face photo (manager uploads + overwrites one), another shop''s staff, a deeper or other path; other shop''s owner, non-member, viewer refused; other buckets unchanged for anon (site-assets upload still works)'
    ELSE E'\nFAIL T17' || v_log END;

  -- T18 employees.hourly_rate (pay) is the owner's only: nobody reads / writes it on the table; owner RPCs
  UPDATE public.employees SET hourly_rate = 15000 WHERE id = e_cash;
  v_log := pg_temp.t_exp(c_mgr,  format('SELECT hourly_rate FROM public.employees WHERE id = %L', e_cash), 'E42501:permission denied%')
        || pg_temp.t_exp(c_own,  format('SELECT hourly_rate FROM public.employees WHERE id = %L', e_cash), 'E42501:permission denied%')
        || pg_temp.t_exp(c_mgr,  format('SELECT name FROM public.employees WHERE id = %L', e_cash), 'ok:__082 cashier')
        || pg_temp.t_exp(c_own,  format('SELECT hourly_rate FROM public.get_employee_hourly_rates(%L) WHERE employee_id = %L', c_real, e_cash), 'ok:15000.00')
        || pg_temp.t_exp(c_mgr,  format('SELECT count(*) FROM public.get_employee_hourly_rates(%L)', c_real), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('SELECT count(*) FROM public.get_employee_hourly_rates(%L)', c_real), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT count(*) FROM public.get_employee_hourly_rates(%L)', c_real), 'E42501:%')
        || pg_temp.t_exp(c_none, format('SELECT count(*) FROM public.get_employee_hourly_rates(%L)', c_real), 'E42501:%')
        || pg_temp.t_exp(c_own,  format('SELECT public.set_employee_hourly_rate(%L, 20000)::text', e_cash), 'ok:')
        || pg_temp.t_exp(c_own,  format('SELECT public.set_employee_hourly_rate(%L, -1)', e_cash), 'E22023:%')
        || pg_temp.t_exp(c_mgr,  format('SELECT public.set_employee_hourly_rate(%L, 1)', e_cash), 'E42501:%')
        || pg_temp.t_exp(c_other, format('SELECT public.set_employee_hourly_rate(%L, 1)', e_cash), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('UPDATE public.employees SET hourly_rate = 1 WHERE id = %L', e_cash), 'E42501:%')
        || pg_temp.t_exp(c_own,  format('UPDATE public.employees SET hourly_rate = 1 WHERE id = %L', e_cash), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('UPDATE public.employees SET notes = ''__082n'' WHERE id = %L', e_cash), 'ok:1')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO public.employees (shop_id, name, pin_hash, role, hourly_rate) VALUES (%L, ''__082 m1'', ''m1__082'', ''cashier'', 1)', c_real), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO public.employees (shop_id, name, pin_hash, role) VALUES (%L, ''__082 m2'', ''m2__082'', ''cashier'')', c_real), 'ok:1');
  SELECT s.id INTO v_u FROM public.staff s JOIN public.employees e ON e.id = s.employee_id WHERE e.pin_hash = 'm2__082';
  IF v_u IS NOT NULL THEN v_tests := v_tests || v_u; END IF;
  report := report || CASE WHEN v_log = ''
      AND (SELECT hourly_rate = 20000 AND notes = '__082n' FROM public.employees WHERE id = e_cash)
    THEN E'\nPASS T18 POS hourly rate: manager and owner cannot read or write employees.hourly_rate on the table (other columns still work for the manager, e.g. notes, adding a cashier without a rate); owner reads it with get_employee_hourly_rates and sets it with set_employee_hourly_rate (negative 22023); manager / cashier / other shop refused'
    ELSE E'\nFAIL T18' || v_log END;

  -- T19 running the migration again: no error, same fingerprints, grants kept; a table-wide SELECT on
  --     employees given in between (as Supabase's defaults would) does not keep hourly_rate readable
  GRANT SELECT ON public.employees TO authenticated;
  BEGIN
    EXECUTE v_body;
    report := report || CASE WHEN
        (SELECT string_agg(fp, ',' ORDER BY t) FROM (
           SELECT t, (SELECT md5(string_agg(policyname || '|' || permissive || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
                        FROM pg_policies WHERE schemaname = split_part(t, '.', 1) AND tablename = split_part(t, '.', 2)) fp
           FROM unnest(ARRAY['public.staff', 'public.staff_schedules', 'public.attendance', 'public.leave_requests', 'public.employee_shifts', 'storage.objects', 'public.employees']) t) x)
          = 'f74f3fd9af2402b10363c46278dd0c49,b57fc2279744125f72d6b5a9e9acd78e,eba4c038858659bdce5bc9118fca5096,729ea5ed155ce95acb06549ac6d45738,9eaff124f66a13fd8c8e72ff0046dfb7,a3cee20de914f999e275570608b2b8bb,6d65eb81189d612c35842c922e4d0ad0'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.verify_staff_pin(uuid,text)'::regprocedure) = '966a25c72c3fc53a81f05bbbb63952b7'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.pos_shift_start(uuid,text)'::regprocedure) = '7929c8722e7bc024b28a305a19f45f9b'
        AND NOT has_column_privilege('authenticated', 'public.employees', 'hourly_rate', 'SELECT')
        AND NOT has_table_privilege('authenticated', 'public.employees', 'SELECT')
        AND pg_temp.t_run(c_own, format('SELECT hourly_rate FROM public.employees WHERE id = %L', e_cash)) LIKE 'E42501:permission denied%'
        AND pg_temp.t_run(c_mgr, format('SELECT name FROM public.employees WHERE id = %L', e_cash)) = 'ok:__082 cashier'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.clock_in_with_pin(uuid,text,numeric,numeric,text,numeric)'::regprocedure) = '174309e1781488e6f2ffd3e62a8a491b'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_all_staff()'::regprocedure) = '399155f9a9cd37ec1f83f849d4b6cad2'
        AND NOT has_function_privilege('anon', 'public.get_kiosk_staff()', 'EXECUTE')
        AND NOT has_table_privilege('anon', 'public.attendance', 'SELECT')
      THEN E'\nPASS T19 second run changes nothing (082 fingerprints, grants kept); a table-wide SELECT on employees given before it is taken back (owner SELECT hourly_rate denied, manager still reads names)' ELSE E'\nFAIL T19 fingerprints after second run' END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T19 second run: ' || SQLERRM;
  END;

  -- T20 the gates: an unexpected policy on a staff table or on storage.objects, or a changed function, stops 082
  v_n := 0;
  CREATE POLICY __082_extra ON public.staff FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '082: public.staff policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __082_extra ON public.staff;
  CREATE POLICY __082_extra ON public.leave_requests FOR SELECT TO anon USING (true);
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '082: public.leave_requests policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __082_extra ON public.leave_requests;
  CREATE POLICY __082_extra ON storage.objects FOR SELECT TO anon USING (bucket_id = 'staff-photos');
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '082: storage.objects policies are not the expected ones%' THEN v_n := v_n + 1; END IF; END;
  DROP POLICY __082_extra ON storage.objects;
  CREATE OR REPLACE FUNCTION public.get_staff_analytics() RETURNS TABLE(staff_id uuid, name text, role text, photo_url text, rating numeric, days_present integer, punctuality_pct numeric, total_hours numeric, total_orders integer, total_sales numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN; END; $f$;
  BEGIN EXECUTE v_body; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '082: public.get_staff_analytics() is not the expected one%' THEN v_n := v_n + 1; END IF; END;
  report := report || CASE WHEN v_n = 4 AND (SELECT prosrc FROM pg_proc WHERE oid = 'public.get_staff_analytics()'::regprocedure) LIKE '%RETURN;%'
    THEN E'\nPASS T20 an unexpected policy (staff, leave_requests, storage.objects) or a changed function (get_staff_analytics) stops the migration before any change'
    ELSE E'\nFAIL T20 gate refused ' || v_n || ' of 4' END;

  -- T21 rows that existed before the test were not touched (count + md5 per table, PIN counters)
  report := report || CASE WHEN pg_temp.t_rows(v_tests) = v_rows0
    THEN E'\nPASS T21 existing rows unchanged: staff ' || split_part(split_part(v_rows0, '|', 1), ':', 1) || ', attendance ' || split_part(split_part(v_rows0, '|', 2), ':', 1)
         || ', leave ' || split_part(split_part(v_rows0, '|', 3), ':', 1) || ', schedules ' || split_part(split_part(v_rows0, '|', 4), ':', 1)
         || ', POS shifts ' || split_part(split_part(v_rows0, '|', 5), ':', 1) || ', files ' || split_part(split_part(v_rows0, '|', 6), ':', 1)
         || ', PIN counters ' || split_part(split_part(v_rows0, '|', 7), ':', 1)
    ELSE E'\nFAIL T21 existing rows changed' END;

  RAISE EXCEPTION '082 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
