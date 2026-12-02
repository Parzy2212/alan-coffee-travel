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
