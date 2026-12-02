-- ============================================================
--  ROLLBACK of migration 082: puts back the policies, grants and function bodies that were live
--  before 082 (checked 2026-12-02), and drops the functions 082 added.
--  Use ONLY if 082 ran and the frontend push failed / was reverted, so the old site (anon key) works
--  again. This REOPENS the holes 082 closed (anyone can read / change staff data). Run 082 again as
--  soon as the new frontend is ready.
--  Function bodies come back identical except for line ends (the originals had CR LF; 082 accepts both).
--  Rows are not touched. pin_attempts rows written by the new RPCs stay (same 047 counter as before).
--  Needs Postgres 17 privilege names (MAINTAIN), as live (checked by docs/check-082-live-before.sql).
-- ============================================================

-- 0) only on the state 082 leaves (or the state before 082, so a second run is harmless)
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
      RAISE EXCEPTION 'rollback-082: % policies are neither the 082 nor the pre-082 ones, nothing changed (fingerprint %)', v_t, v_fp;
    END IF;
  END LOOP;
  -- functions 082 adds: absent (before 082 / second rollback) or exactly 082's; functions 082 changes:
  -- the pre-082 body, the body this file writes, or 082's
  FOR v_t, v_fp IN
    SELECT f, (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(f))
    FROM unnest(ARRAY['public.my_staff_ids(text[])', 'public.my_managed_staff_ids()', 'public.staff_photo_path_ok(text)',
                      'public.staff_pin_check(uuid,text)', 'public.clock_in_with_pin(uuid,text,numeric,numeric,text,numeric)',
                      'public.clock_out_with_pin(uuid,text,text)', 'public.get_kiosk_staff()', 'public.get_staff_private(uuid)',
                      'public.set_staff_face(uuid,text,jsonb)', 'public.decide_leave_request(uuid,boolean)',
                      'public.pos_shift_start(uuid,text)', 'public.pos_shift_end(uuid)', 'public.get_employee_hourly_rates(uuid)',
                      'public.set_employee_hourly_rate(uuid,numeric)', 'public.verify_staff_pin(uuid,text)',
                      'public.get_staff_today_status()', 'public.get_staff_analytics()', 'public.get_staff_performance(uuid,integer)',
                      'public.get_all_staff()']) f
  LOOP
    IF v_fp IS NULL AND v_t NOT IN ('public.verify_staff_pin(uuid,text)', 'public.get_staff_today_status()', 'public.get_staff_analytics()',
                                     'public.get_staff_performance(uuid,integer)', 'public.get_all_staff()') THEN
      CONTINUE;
    END IF;
    IF ((v_t, v_fp) IN (('public.get_all_staff()', 'f958a23cf4a35edf686f177c25bcf653'),
                        ('public.get_staff_analytics()', '42c2bd98bc67df0acb6d424a33bb64bb'),
                        ('public.get_staff_performance(uuid,integer)', 'f7044af8df05645afea666cf9a4f244b'),
                        ('public.get_staff_today_status()', '2fac12dd1a413da3768f3e8f2f4c6fb8'),
                        ('public.my_staff_ids(text[])', 'a55eab6da7f5d59274215db8ae831397'),
                        ('public.my_managed_staff_ids()', '8004fc0d98b69e16decb896ba7db8895'),
                        ('public.staff_photo_path_ok(text)', '146cf833784aaab4812cb217f52f8700'),
                        ('public.staff_pin_check(uuid,text)', '27bd2cc5656416e96773c3384002826d'),
                        ('public.verify_staff_pin(uuid,text)', '966a25c72c3fc53a81f05bbbb63952b7'),
                        ('public.clock_in_with_pin(uuid,text,numeric,numeric,text,numeric)', '174309e1781488e6f2ffd3e62a8a491b'),
                        ('public.clock_out_with_pin(uuid,text,text)', '0049f5e01f7335e395cb17c88d8856cb'),
                        ('public.get_kiosk_staff()', '60fbf350cf1d810b7a8df211b28b0a2d'),
                        ('public.pos_shift_start(uuid,text)', 'a0d5525838dacc8d36c9afcf8a82a682'),
                        ('public.pos_shift_end(uuid)', '81c3c5d38af9c6c461563375b4229d11'),
                        ('public.get_employee_hourly_rates(uuid)', 'f57099c8313955b3ef2376357786e802'),
                        ('public.set_employee_hourly_rate(uuid,numeric)', '0d0e049a5dc590686ba9f830f6c3acfb'),
                        ('public.get_staff_private(uuid)', 'af36545d35876d1a0aaee5275078c714'),
                        ('public.set_staff_face(uuid,text,jsonb)', '976cb47fbe57905927f7e625765750df'),
                        ('public.decide_leave_request(uuid,boolean)', '374920e207c45823f1bbafe510e4965d'),
                        ('public.verify_staff_pin(uuid,text)', '717f0db7014865f8657ec42444429dfb'),
                        ('public.verify_staff_pin(uuid,text)', 'b87646f686c2a57f3c646732f9ef5101'),
                        ('public.get_staff_today_status()', 'dd1a13f9afdc634a0246d33c3abae916'),
                        ('public.get_staff_today_status()', '78e02c918cb7d60d0f33cc44f38d88a0'),
                        ('public.get_staff_analytics()', 'e41828282e990647de5de717d131c8b8'),
                        ('public.get_staff_analytics()', 'be0b6e66e4404706a4b5b558df3f2a08'),
                        ('public.get_staff_performance(uuid,integer)', 'f1832efcb70aaf1b3f991a4e3761d99b'),
                        ('public.get_staff_performance(uuid,integer)', '0e801b6d6273d841d601eec4a59483d7'),
                        ('public.get_all_staff()', 'e60afbd18c1de56e0b0a93c233154ee2'),
                        ('public.get_all_staff()', '879d7976f1243e43c2923fac8ee3667a'))) IS NOT TRUE THEN
      RAISE EXCEPTION 'rollback-082: % is neither the 082 nor the pre-082 one, nothing changed (body md5 %)', v_t, v_fp;
    END IF;
  END LOOP;
END
$chk$;

-- 1) drop the 082 policies
DROP POLICY IF EXISTS staff_member_select ON public.staff;
DROP POLICY IF EXISTS staff_owner_update ON public.staff;
DROP POLICY IF EXISTS attendance_member_select ON public.attendance;
DROP POLICY IF EXISTS attendance_owner_insert ON public.attendance;
DROP POLICY IF EXISTS attendance_owner_update ON public.attendance;
DROP POLICY IF EXISTS attendance_owner_delete ON public.attendance;
DROP POLICY IF EXISTS leave_member_select ON public.leave_requests;
DROP POLICY IF EXISTS leave_member_insert_pending ON public.leave_requests;
DROP POLICY IF EXISTS leave_owner_update ON public.leave_requests;
DROP POLICY IF EXISTS leave_owner_delete ON public.leave_requests;
DROP POLICY IF EXISTS schedules_member_select ON public.staff_schedules;
DROP POLICY IF EXISTS schedules_managed_insert ON public.staff_schedules;
DROP POLICY IF EXISTS schedules_managed_update ON public.staff_schedules;
DROP POLICY IF EXISTS schedules_managed_delete ON public.staff_schedules;
DROP POLICY IF EXISTS shifts_member_select ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_staff_insert ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_staff_update ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_owner_insert ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_owner_update ON public.employee_shifts;
DROP POLICY IF EXISTS shifts_owner_delete ON public.employee_shifts;
DROP POLICY IF EXISTS staff_photos_no_anon ON storage.objects;
DROP POLICY IF EXISTS staff_photos_member_select ON storage.objects;
DROP POLICY IF EXISTS staff_photos_member_insert ON storage.objects;
DROP POLICY IF EXISTS staff_photos_member_update ON storage.objects;

-- 2) the pre-082 policies (text from pg_policies before 082)
DROP POLICY IF EXISTS "anon: all attendance" ON public.attendance;
CREATE POLICY "anon: all attendance" ON public.attendance AS PERMISSIVE FOR ALL TO anon
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS shifts_anon_all ON public.employee_shifts;
CREATE POLICY shifts_anon_all ON public.employee_shifts AS PERMISSIVE FOR ALL TO anon
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS shifts_shop_member ON public.employee_shifts;
CREATE POLICY shifts_shop_member ON public.employee_shifts AS PERMISSIVE FOR ALL TO authenticated
  USING ((shop_id IN ( SELECT shop_users.shop_id
   FROM shop_users
  WHERE ((shop_users.user_id = auth.uid()) AND (shop_users.active = true)))))
  WITH CHECK ((shop_id IN ( SELECT shop_users.shop_id
   FROM shop_users
  WHERE ((shop_users.user_id = auth.uid()) AND (shop_users.active = true)))));
DROP POLICY IF EXISTS "anon all leave_requests" ON public.leave_requests;
CREATE POLICY "anon all leave_requests" ON public.leave_requests AS PERMISSIVE FOR ALL TO anon
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "manager: select all leave_requests" ON public.leave_requests;
CREATE POLICY "manager: select all leave_requests" ON public.leave_requests AS PERMISSIVE FOR SELECT TO authenticated
  USING ((get_my_role() = 'manager'::text));
DROP POLICY IF EXISTS "manager: update leave_requests" ON public.leave_requests;
CREATE POLICY "manager: update leave_requests" ON public.leave_requests AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((get_my_role() = 'manager'::text))
  WITH CHECK ((get_my_role() = 'manager'::text));
DROP POLICY IF EXISTS "owner: all on leave_requests" ON public.leave_requests;
CREATE POLICY "owner: all on leave_requests" ON public.leave_requests AS PERMISSIVE FOR ALL TO authenticated
  USING ((get_my_role() = 'owner'::text))
  WITH CHECK ((get_my_role() = 'owner'::text));
DROP POLICY IF EXISTS "staff: insert leave_requests" ON public.leave_requests;
CREATE POLICY "staff: insert leave_requests" ON public.leave_requests AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((get_my_role() = 'staff'::text) AND (staff_id = auth.uid())));
DROP POLICY IF EXISTS "staff: select own leave_requests" ON public.leave_requests;
CREATE POLICY "staff: select own leave_requests" ON public.leave_requests AS PERMISSIVE FOR SELECT TO authenticated
  USING (((get_my_role() = 'staff'::text) AND (staff_id = auth.uid())));
DROP POLICY IF EXISTS "staff: update own pending leave_requests" ON public.leave_requests;
CREATE POLICY "staff: update own pending leave_requests" ON public.leave_requests AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((get_my_role() = 'staff'::text) AND (staff_id = auth.uid()) AND (status = 'pending'::text)))
  WITH CHECK (((get_my_role() = 'staff'::text) AND (staff_id = auth.uid())));
DROP POLICY IF EXISTS "anon: read active staff" ON public.staff;
CREATE POLICY "anon: read active staff" ON public.staff AS PERMISSIVE FOR SELECT TO anon
  USING ((is_active = true));
DROP POLICY IF EXISTS "anon: write staff" ON public.staff;
CREATE POLICY "anon: write staff" ON public.staff AS PERMISSIVE FOR ALL TO anon
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS f_staff_shop_read ON public.staff;
CREATE POLICY f_staff_shop_read ON public.staff AS PERMISSIVE FOR SELECT TO authenticated
  USING (real_shop_role_in(ARRAY['owner'::text, 'manager'::text]));
DROP POLICY IF EXISTS "manager: select all staff" ON public.staff;
CREATE POLICY "manager: select all staff" ON public.staff AS PERMISSIVE FOR SELECT TO authenticated
  USING ((get_my_role() = 'manager'::text));
DROP POLICY IF EXISTS "manager: update staff" ON public.staff;
CREATE POLICY "manager: update staff" ON public.staff AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((get_my_role() = 'manager'::text))
  WITH CHECK ((get_my_role() = 'manager'::text));
DROP POLICY IF EXISTS "owner: all on staff" ON public.staff;
CREATE POLICY "owner: all on staff" ON public.staff AS PERMISSIVE FOR ALL TO authenticated
  USING ((get_my_role() = 'owner'::text))
  WITH CHECK ((get_my_role() = 'owner'::text));
DROP POLICY IF EXISTS "staff: select own row" ON public.staff;
CREATE POLICY "staff: select own row" ON public.staff AS PERMISSIVE FOR SELECT TO authenticated
  USING (((get_my_role() = 'staff'::text) AND (id = auth.uid())));
DROP POLICY IF EXISTS "staff: update own row" ON public.staff;
CREATE POLICY "staff: update own row" ON public.staff AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((get_my_role() = 'staff'::text) AND (id = auth.uid())))
  WITH CHECK (((get_my_role() = 'staff'::text) AND (id = auth.uid())));
DROP POLICY IF EXISTS anon_delete_staff_schedules ON public.staff_schedules;
CREATE POLICY anon_delete_staff_schedules ON public.staff_schedules AS PERMISSIVE FOR DELETE TO anon
  USING (true);
DROP POLICY IF EXISTS anon_insert_staff_schedules ON public.staff_schedules;
CREATE POLICY anon_insert_staff_schedules ON public.staff_schedules AS PERMISSIVE FOR INSERT TO anon
  WITH CHECK (true);
DROP POLICY IF EXISTS anon_select_staff_schedules ON public.staff_schedules;
CREATE POLICY anon_select_staff_schedules ON public.staff_schedules AS PERMISSIVE FOR SELECT TO anon
  USING (true);
DROP POLICY IF EXISTS "anon: read staff photos" ON storage.objects;
CREATE POLICY "anon: read staff photos" ON storage.objects AS PERMISSIVE FOR SELECT TO anon
  USING ((bucket_id = 'staff-photos'::text));
DROP POLICY IF EXISTS "anon: update staff photos" ON storage.objects;
CREATE POLICY "anon: update staff photos" ON storage.objects AS PERMISSIVE FOR UPDATE TO anon
  USING ((bucket_id = 'staff-photos'::text));
DROP POLICY IF EXISTS "anon: upload staff photos" ON storage.objects;
CREATE POLICY "anon: upload staff photos" ON storage.objects AS PERMISSIVE FOR INSERT TO anon
  WITH CHECK ((bucket_id = 'staff-photos'::text));

-- 3) the pre-082 table and column grants
REVOKE ALL ON public.staff, public.staff_schedules, public.attendance, public.leave_requests, public.employee_shifts FROM anon, authenticated;
GRANT ALL ON public.staff_schedules, public.attendance, public.leave_requests TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON public.employee_shifts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE, MAINTAIN ON public.staff TO anon, authenticated;
GRANT SELECT (id, name, role, photo_url, is_active, created_at, name_lo, name_th, avatar_url, scheduled_start_time,
              shop_id, employee_id) ON public.staff TO anon, authenticated;
GRANT SELECT (phone, hourly_rate_lak, performance_score, salary, salary_type, start_date, skills, notes, rating,
              face_descriptor, hours_per_day) ON public.staff TO authenticated;
-- employees as 080 left it (082 only took hourly_rate away)
REVOKE SELECT, INSERT, UPDATE ON public.employees FROM authenticated;
GRANT INSERT, UPDATE ON public.employees TO authenticated;
GRANT SELECT (id, shop_id, name, photo_url, role, is_active, hourly_rate, notes, created_at, updated_at) ON public.employees TO authenticated;

-- 4) the pre-082 function bodies (082 changed verify_staff_pin's result type, so it is recreated)
DROP FUNCTION IF EXISTS public.verify_staff_pin(uuid, text);
CREATE OR REPLACE FUNCTION public.verify_staff_pin(p_staff_id uuid, p_pin text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  DECLARE
    v_scope text := 'staff:' || p_staff_id::text;
    v_wait int;
    v_ok boolean;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM staff WHERE id = p_staff_id) THEN
      RETURN false;
    END IF;
    IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN
      RETURN false;
    END IF;

    v_wait := pin_attempt_wait(v_scope);
    IF v_wait > 0 THEN
      RAISE EXCEPTION 'PIN_LOCKED'
        USING DETAIL = v_wait::text,
              HINT = 'retry after ' || v_wait || ' seconds';
    END IF;

    SELECT e.pin_hash = crypt(p_pin, e.pin_hash)
           AND e.is_active IS TRUE
           AND s.is_active IS TRUE
    INTO v_ok
    FROM staff s
    JOIN employees e ON e.id = s.employee_id
                    AND e.shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid
    WHERE s.id = p_staff_id;
    v_ok := COALESCE(v_ok, false);

    PERFORM pin_attempt_record(v_scope, v_ok, 5, 60, 1800);
    RETURN v_ok;
  END;
  $function$
;

CREATE OR REPLACE FUNCTION public.get_staff_today_status()
 RETURNS TABLE(id uuid, name text, name_th text, name_lo text, role text, photo_url text, clock_in timestamp with time zone, clock_out timestamp with time zone, today_status text, late_minutes integer, hours_worked numeric, clock_in_lat numeric, clock_in_lng numeric, clock_in_photo text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE;
BEGIN
  RETURN QUERY
    SELECT
      s.id,
      s.name,
      s.name_th,
      s.name_lo,
      s.role,
      COALESCE(s.avatar_url, s.photo_url)  AS photo_url,
      a.clock_in,
      a.clock_out,
      COALESCE(a.status, 'absent')::TEXT   AS today_status,
      COALESCE(a.late_minutes, 0),
      CASE
        WHEN a.clock_in IS NOT NULL AND a.clock_out IS NOT NULL
        THEN ROUND(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0, 2)
        ELSE NULL
      END                                  AS hours_worked,
      a.clock_in_lat,
      a.clock_in_lng,
      a.clock_in_photo
    FROM staff s
    LEFT JOIN attendance a ON a.staff_id = s.id AND a.date = v_today
    WHERE s.is_active = TRUE
    ORDER BY
      CASE COALESCE(a.status, 'absent')
        WHEN 'present' THEN 1
        WHEN 'late'    THEN 2
        WHEN 'leave'   THEN 3
        WHEN 'absent'  THEN 4
        ELSE 5
      END,
      s.name;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_staff_analytics()
 RETURNS TABLE(staff_id uuid, name text, role text, photo_url text, rating numeric, days_present integer, punctuality_pct numeric, total_hours numeric, total_orders integer, total_sales numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - 29;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE;
BEGIN
  RETURN QUERY
    WITH att AS (
      SELECT
        a.staff_id,
        COUNT(*)  FILTER (WHERE a.status IN ('present','late'))::INTEGER AS days_present,
        COUNT(*)  FILTER (WHERE a.status = 'present')::INTEGER           AS days_on_time,
        ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (a.clock_out - a.clock_in)) / 3600.0)
          FILTER (WHERE a.clock_out IS NOT NULL), 0)::NUMERIC, 2)        AS total_hours
      FROM attendance a
      WHERE a.date BETWEEN v_since AND v_today
      GROUP BY a.staff_id
    ),
    sales AS (
      SELECT
        o.staff_id,
        COUNT(DISTINCT o.id)::INTEGER              AS total_orders,
        ROUND(COALESCE(SUM(o.total_lak), 0)::NUMERIC, 0) AS total_sales
      FROM orders o
      WHERE o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE BETWEEN v_since AND v_today
      GROUP BY o.staff_id
    )
    SELECT
      s.id,
      s.name,
      s.role,
      COALESCE(s.avatar_url, s.photo_url)  AS photo_url,
      COALESCE(s.rating, 5.0),
      COALESCE(att.days_present, 0),
      ROUND(CASE WHEN COALESCE(att.days_present, 0) > 0
                 THEN att.days_on_time::NUMERIC / att.days_present * 100 ELSE 100 END, 1),
      COALESCE(att.total_hours, 0),
      COALESCE(sales.total_orders, 0),
      COALESCE(sales.total_sales,  0)
    FROM staff s
    LEFT JOIN att   ON att.staff_id   = s.id
    LEFT JOIN sales ON sales.staff_id = s.id
    WHERE s.is_active = TRUE
    ORDER BY COALESCE(att.days_present, 0) DESC, s.name;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_staff_performance(p_staff_id uuid, p_days integer DEFAULT 30)
 RETURNS TABLE(days_checked integer, days_present integer, days_on_time integer, days_late integer, total_hours numeric, punctuality_pct numeric, avg_late_min numeric, total_orders integer, total_sales numeric, orders_per_hour numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_since DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE - p_days + 1;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Vientiane')::DATE;
BEGIN
  RETURN QUERY
    WITH att AS (
      SELECT
        COUNT(*)  FILTER (WHERE status IN ('present','late'))::INTEGER AS days_present,
        COUNT(*)  FILTER (WHERE status = 'present')::INTEGER           AS days_on_time,
        COUNT(*)  FILTER (WHERE status = 'late')::INTEGER              AS days_late,
        COALESCE(SUM(EXTRACT(EPOCH FROM (clock_out - clock_in)) / 3600.0)
          FILTER (WHERE clock_out IS NOT NULL), 0)::NUMERIC            AS total_hours,
        COALESCE(AVG(late_minutes) FILTER (WHERE status = 'late'), 0)::NUMERIC AS avg_late_min
      FROM attendance
      WHERE staff_id = p_staff_id AND date BETWEEN v_since AND v_today
    ),
    sales AS (
      SELECT
        COUNT(DISTINCT o.id)::INTEGER          AS total_orders,
        COALESCE(SUM(o.total_lak), 0)::NUMERIC AS total_sales
      FROM orders o
      WHERE o.staff_id = p_staff_id AND o.status = 'paid'
        AND (o.created_at AT TIME ZONE 'Asia/Vientiane')::DATE BETWEEN v_since AND v_today
    )
    SELECT
      p_days,
      att.days_present,
      att.days_on_time,
      att.days_late,
      ROUND(att.total_hours, 2),
      ROUND(CASE WHEN att.days_present > 0
                 THEN att.days_on_time::NUMERIC / att.days_present * 100 ELSE 100 END, 1),
      ROUND(att.avg_late_min, 1),
      sales.total_orders,
      ROUND(sales.total_sales, 0),
      ROUND(CASE WHEN att.total_hours > 0
                 THEN sales.total_orders::NUMERIC / att.total_hours ELSE 0 END, 2)
    FROM att, sales;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_all_staff()
 RETURNS TABLE(id uuid, name text, name_th text, name_lo text, role text, phone text, photo_url text, is_active boolean, salary numeric, salary_type text, hourly_rate_lak numeric, hours_per_day numeric, scheduled_start_time time without time zone, start_date date, skills text[], notes text, rating numeric, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_real_shop_role('{owner,manager}'::text[]);
  RETURN QUERY
    SELECT
      s.id, s.name, s.name_th, s.name_lo, s.role, s.phone,
      COALESCE(s.avatar_url, s.photo_url), s.is_active,
      s.salary, s.salary_type, s.hourly_rate_lak,
      s.hours_per_day, s.scheduled_start_time,
      s.start_date, s.skills, s.notes, COALESCE(s.rating, 5.0),
      s.created_at
    FROM staff s
    ORDER BY s.is_active DESC, s.name;
END;
$function$
;

-- 5) the pre-082 function grants
GRANT EXECUTE ON FUNCTION public.verify_staff_pin(uuid, text) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.clock_in(uuid, numeric, numeric, text, numeric) TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_today_status() TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_analytics() TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_performance(uuid, integer) TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_performance_score(uuid, date, date, boolean) TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_staff_active(uuid) TO PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_all_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_all_staff() TO authenticated;

-- 6) the functions 082 added (no policy uses them any more)
DROP FUNCTION IF EXISTS public.decide_leave_request(uuid, boolean);
DROP FUNCTION IF EXISTS public.pos_shift_start(uuid, text);
DROP FUNCTION IF EXISTS public.pos_shift_end(uuid);
DROP FUNCTION IF EXISTS public.get_employee_hourly_rates(uuid);
DROP FUNCTION IF EXISTS public.set_employee_hourly_rate(uuid, numeric);
DROP FUNCTION IF EXISTS public.set_staff_face(uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.get_staff_private(uuid);
DROP FUNCTION IF EXISTS public.get_kiosk_staff();
DROP FUNCTION IF EXISTS public.clock_out_with_pin(uuid, text, text);
DROP FUNCTION IF EXISTS public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric);
DROP FUNCTION IF EXISTS public.staff_pin_check(uuid, text);
DROP FUNCTION IF EXISTS public.staff_photo_path_ok(text);
DROP FUNCTION IF EXISTS public.my_managed_staff_ids();
DROP FUNCTION IF EXISTS public.my_staff_ids(text[]);
