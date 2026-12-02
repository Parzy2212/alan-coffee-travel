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
  s_new    uuid;
BEGIN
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
         WHERE NOT (t.scope = ANY (SELECT 'staff:' || x FROM unnest(p_staff) x))))
  $f$;
  v_rows0 := pg_temp.t_rows('{}');

  -- ---- body of 082 ----
  v_body := $body$
__BODY__
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/082_staff_data_shop_members_only.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM 'd6def5ccf902e23576e79d5da5340132' THEN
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
    (v_shop2, c_other, '__082other@test.invalid', 'owner',   true);
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__082 cashier', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_cash;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__082 manager', extensions.crypt('5678', extensions.gen_salt('bf', 4)), 'manager', true) RETURNING id INTO e_mgr;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (v_shop2, '__082 other', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_oth;
  SELECT id INTO s_cash FROM public.staff WHERE employee_id = e_cash;
  SELECT id INTO s_mgr FROM public.staff WHERE employee_id = e_mgr;
  INSERT INTO public.staff (name, role, is_active, shop_id, employee_id) VALUES ('__082 other', 'cashier', true, v_shop2, e_oth) RETURNING id INTO s_oth;
  v_tests := ARRAY[s_cash, s_mgr, s_oth];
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
      AND (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY[CASE WHEN p.proname IN ('staff_pin_check', 'verify_staff_pin') THEN 'search_path=public, extensions, pg_temp' ELSE 'search_path=public, pg_temp' END]
                           AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                           AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = (p.proname <> 'staff_pin_check'))
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('my_staff_ids', 'my_managed_staff_ids', 'staff_photo_path_ok',
             'staff_pin_check', 'verify_staff_pin', 'clock_in_with_pin', 'clock_out_with_pin', 'get_kiosk_staff', 'get_staff_today_status',
             'get_staff_analytics', 'get_staff_performance', 'get_all_staff', 'get_staff_private', 'set_staff_face', 'decide_leave_request'))
      AND (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('my_staff_ids', 'my_managed_staff_ids', 'staff_photo_path_ok',
             'staff_pin_check', 'verify_staff_pin', 'clock_in_with_pin', 'clock_out_with_pin', 'get_kiosk_staff', 'get_staff_today_status',
             'get_staff_analytics', 'get_staff_performance', 'get_all_staff', 'get_staff_private', 'set_staff_face', 'decide_leave_request')) = 15
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public.clock_in(uuid,numeric,numeric,text,numeric)', 'public.compute_performance_score(uuid,date,date,boolean)',
                                                 'public.toggle_staff_active(uuid)']) f
                      WHERE has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE'))
      AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'staff_photos_no_anon'
                    AND permissive = 'RESTRICTIVE' AND roles = '{anon}' AND cmd = 'ALL')
      AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'anon: % staff photos')
    THEN E'\nPASS T1 no anon / get_my_role policy, RLS on, anon has no table or column right on the 5 tables, signed-in users read 12 non-HR staff columns only and cannot insert / delete staff or change id / name / shop / employee / PIN columns; 15 functions definer + search_path, anon none, staff_pin_check internal; old clock_in, compute_performance_score, toggle_staff_active nobody; staff-photos restrictive anon policy'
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
      format('SELECT ok FROM public.staff_pin_check(%L, ''1234'')', s_cash)] LOOP
    v_log := v_log || pg_temp.t_exp(NULL, v_r, 'E42501:permission denied for function%');
  END LOOP;
  report := report || CASE WHEN v_log = '' AND NOT EXISTS (SELECT 1 FROM public.pin_attempts WHERE scope = 'staff:' || s_cash)
    THEN E'\nPASS T4 anon: all 18 staff functions refused (today status with GPS / photos, analytics, performance, kiosk list, HR list, private HR, PIN, clock in / out, face, leave, helpers); no PIN attempt counted'
    ELSE E'\nFAIL T4' || v_log END;

  -- T5 wrong PINs count against the 047 limit, shared by verify_staff_pin and the clock RPCs:
  --    2 wrong (verify) + 3 wrong (clock in) = 5 -> locked 60 s; then even the right PIN is refused with the seconds
  v_log := pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''0000'')', s_cash), 'ok:false')
        || pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''0001'')', s_cash), 'ok:false')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''success'') || ''/'' || (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0002'', 17.9, 102.6, ''p'', 5) t(r)', s_cash), 'ok:false/PIN_WRONG/0')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0003'') t(r)', s_cash), 'ok:PIN_WRONG/0')
        || pg_temp.t_exp(c_cash, format('SELECT (r->>''error'') || ''/'' || (r->>''locked_seconds'') FROM public.clock_in_with_pin(%L, ''0004'') t(r)', s_cash), 'ok:PIN_WRONG/60');
  v_r := pg_temp.t_run(c_cash, format('SELECT public.clock_in_with_pin(%L, ''1234'')', s_cash));
  v_ok := v_r ~ '^EP0001:PIN_LOCKED:[0-9]+$' AND split_part(v_r, ':', 3)::int BETWEEN 1 AND 60;
  IF NOT v_ok THEN v_log := v_log || ' [right PIN while locked => ' || v_r || ']'; END IF;
  v_log := v_log
        || pg_temp.t_exp(c_cash, format('SELECT public.verify_staff_pin(%L, ''1234'')', s_cash), 'EP0001:PIN_LOCKED:%')
        || pg_temp.t_exp(c_cash, format('SELECT public.clock_out_with_pin(%L, ''1234'')', s_cash), 'EP0001:PIN_LOCKED:%');
  report := report || CASE WHEN v_log = ''
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_cash)
      AND (SELECT fail_count = 5 AND locked_until > now() FROM public.pin_attempts WHERE scope = 'staff:' || s_cash)
    THEN E'\nPASS T5 cashier: wrong PIN refused and counted (2 via verify_staff_pin + 3 via clock_in_with_pin, PIN_WRONG with locked_seconds 0,0,60); then the right PIN is refused: PIN_LOCKED, DETAIL ' || split_part(v_r, ':', 3) || ' s (clock in, verify, clock out); nothing written'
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
        || pg_temp.t_exp(c_own,  format('SELECT public.decide_leave_request(%L, true)', gen_random_uuid()), 'EP0002:%')
        || pg_temp.t_exp(c_own,  format('DELETE FROM public.leave_requests WHERE id = %L', lv_b), 'ok:1');
  report := report || CASE WHEN v_log = ''
      AND (SELECT string_agg(date - v_d0 || ':' || status || ':' || COALESCE(leave_type, '-'), ',' ORDER BY date) FROM public.attendance
             WHERE staff_id = s_cash AND date BETWEEN v_d0 AND v_d0 + 2) = '0:leave:sick,1:present:-,2:leave:sick'
      AND (SELECT status FROM public.leave_requests WHERE id = lv_a) = 'approved'
      AND (SELECT status FROM public.leave_requests WHERE id = lv_c) = 'approved'
      AND (SELECT count(*) FROM public.attendance WHERE staff_id = s_mgr AND date = v_d0 AND status = 'leave') = 1
    THEN E'\nPASS T13 leave: cashier adds pending (explicit or default) without PIN, ''approved'' or other shop refused, cannot read / update / decide; manager approves a cashier''s leave (absent day -> leave, day with a clock-in kept and reported, missing day added), rejects another, refused for a manager''s leave, a decided one and a cashier''s leave starting before today (owner approves that one); owner approves the manager''s; unknown id P0002'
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

  -- T16 POS shifts: members read; owner / manager / cashier open and close; only the owner deletes
  v_log := pg_temp.t_exp(c_cash, format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_cash), 'ok:1')
        || pg_temp.t_exp(c_cash, format('UPDATE public.employee_shifts SET clocked_out = now() WHERE employee_id = %L', e_cash), 'ok:1')
        || pg_temp.t_exp(c_cash, format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'ok:0')
        || pg_temp.t_exp(c_mgr,  format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'ok:0')
        || pg_temp.t_exp(c_view, format('SELECT count(*) FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'ok:1')
        || pg_temp.t_exp(c_view, format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', c_real, e_cash), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO public.employee_shifts (shop_id, employee_id) VALUES (%L, %L)', v_shop2, e_oth), 'E42501:%')
        || pg_temp.t_exp(c_none, format('SELECT count(*) FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'ok:0')
        || pg_temp.t_exp(c_own,  format('DELETE FROM public.employee_shifts WHERE employee_id = %L', e_cash), 'ok:1');
  report := report || CASE WHEN v_log = ''
    THEN E'\nPASS T16 POS shifts: cashier opens / closes, cannot delete (manager neither); viewer reads but cannot open; other shop refused; non-member sees 0; owner deletes'
    ELSE E'\nFAIL T16' || v_log END;

  -- T17 staff-photos: anon cannot list / upload / overwrite; members write their shop's paths
  --     (kiosk: attendance/<staff>/..., face photo: avatars/<staff>_... owner / manager only)
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('staff-photos', 'attendance/' || s_oth || '/seed__082.jpg'),
    ('staff-photos', 'attendance/' || s_cash || '/seed__082.jpg');
  v_log := pg_temp.t_exp(NULL, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''staff-photos''', 'ok:0')
        || pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/a__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(NULL, 'UPDATE storage.objects SET metadata = ''{}'' WHERE bucket_id = ''staff-photos''', 'ok:0')
        || pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L) ON CONFLICT (bucket_id, name) DO UPDATE SET metadata = ''{}''', 'attendance/' || s_cash || '/seed__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/in__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L) ON CONFLICT (bucket_id, name) DO UPDATE SET metadata = ''{"x": 1}''', 'attendance/' || s_cash || '/in__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_own, format('UPDATE storage.objects SET metadata = ''{"x": 1}'' WHERE name = %L', 'attendance/' || s_cash || '/seed__082.jpg'), 'ok:0')
        || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''staff-photos'' AND name LIKE ''%\_\_082%''', 'ok:2')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'avatars/' || s_cash || '_c__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'avatars/' || s_cash || '_m__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_mgr,  format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L) ON CONFLICT (bucket_id, name) DO UPDATE SET metadata = ''{"x": 1}'' RETURNING id', 'avatars/' || s_cash || '_m__082.jpg'), 'ok:1')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_oth || '/x__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/deep/x__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_cash, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', ''other/x__082.jpg'')', 'E42501:%')
        || pg_temp.t_exp(c_other, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/y__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_none, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/z__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(c_view, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', %L)', 'attendance/' || s_cash || '/v__082.jpg'), 'E42501:%')
        || pg_temp.t_exp(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''site-assets'', ''probe__082.txt'')', 'ok:1');
  v_log := v_log || pg_temp.t_exp(NULL, 'DELETE FROM storage.objects WHERE bucket_id = ''staff-photos''', 'ok:0');
  report := report || CASE WHEN v_log = '' AND (SELECT metadata FROM storage.objects WHERE name = 'avatars/' || s_cash || '_m__082.jpg') = '{"x": 1}'::jsonb
      AND (SELECT metadata FROM storage.objects WHERE name = 'attendance/' || s_cash || '/in__082.jpg') IS DISTINCT FROM '{"x": 1}'::jsonb
      AND (SELECT count(*) FROM storage.objects WHERE bucket_id = 'staff-photos' AND name LIKE '%\_\_082%') = 4
    THEN E'\nPASS T17 staff-photos: anon lists 0, upload / overwrite / upsert / delete refused; cashier uploads a kiosk photo of its shop''s staff and lists only those, cannot overwrite it (owner neither), cannot upload a face photo (manager uploads + overwrites one), another shop''s staff, a deeper or other path; other shop''s owner, non-member, viewer refused; other buckets unchanged for anon (site-assets upload still works)'
    ELSE E'\nFAIL T17' || v_log END;

  -- T18 running the migration again: no error, same fingerprints, grants kept
  BEGIN
    EXECUTE v_body;
    report := report || CASE WHEN
        (SELECT string_agg(fp, ',' ORDER BY t) FROM (
           SELECT t, (SELECT md5(string_agg(policyname || '|' || cmd || '|' || roles::text || '|' || COALESCE(qual, '') || '|' || COALESCE(with_check, ''), ';' ORDER BY policyname))
                        FROM pg_policies WHERE schemaname = split_part(t, '.', 1) AND tablename = split_part(t, '.', 2)) fp
           FROM unnest(ARRAY['public.staff', 'public.staff_schedules', 'public.attendance', 'public.leave_requests', 'public.employee_shifts', 'storage.objects']) t) x)
          = '5d3a5719bafed349947771ab117ea819,f95df3cfe16738dcaee7557e0c5977f2,e7d4062da7f71265f48306deb1329f60,8e4b9b32d3b049e2596b72218a609683,1a60f8ff3af466c0a2dbc1b856b130dd,10da9d5473af507279ae240d4f4c0ce8'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.verify_staff_pin(uuid,text)'::regprocedure) = 'f1d8aa100c9738e63a6e7ba8049c8362'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.clock_in_with_pin(uuid,text,numeric,numeric,text,numeric)'::regprocedure) = '174309e1781488e6f2ffd3e62a8a491b'
        AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_all_staff()'::regprocedure) = 'f958a23cf4a35edf686f177c25bcf653'
        AND NOT has_function_privilege('anon', 'public.get_kiosk_staff()', 'EXECUTE')
        AND NOT has_table_privilege('anon', 'public.attendance', 'SELECT')
      THEN E'\nPASS T18 second run changes nothing (082 fingerprints, grants kept)' ELSE E'\nFAIL T18 fingerprints after second run' END;
  EXCEPTION WHEN OTHERS THEN report := report || E'\nFAIL T18 second run: ' || SQLERRM;
  END;

  -- T19 the gates: an unexpected policy on a staff table or on storage.objects, or a changed function, stops 082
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
    THEN E'\nPASS T19 an unexpected policy (staff, leave_requests, storage.objects) or a changed function (get_staff_analytics) stops the migration before any change'
    ELSE E'\nFAIL T19 gate refused ' || v_n || ' of 4' END;

  -- T20 rows that existed before the test were not touched (count + md5 per table, PIN counters)
  report := report || CASE WHEN pg_temp.t_rows(v_tests) = v_rows0
    THEN E'\nPASS T20 existing rows unchanged: staff ' || split_part(split_part(v_rows0, '|', 1), ':', 1) || ', attendance ' || split_part(split_part(v_rows0, '|', 2), ':', 1)
         || ', leave ' || split_part(split_part(v_rows0, '|', 3), ':', 1) || ', schedules ' || split_part(split_part(v_rows0, '|', 4), ':', 1)
         || ', POS shifts ' || split_part(split_part(v_rows0, '|', 5), ':', 1) || ', files ' || split_part(split_part(v_rows0, '|', 6), ':', 1)
         || ', PIN counters ' || split_part(split_part(v_rows0, '|', 7), ':', 1)
    ELSE E'\nFAIL T20 existing rows changed' END;

  RAISE EXCEPTION '082 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
