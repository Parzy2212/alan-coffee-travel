-- ============================================================
--  Test for migration 084 (clock in / out with a one-time code, face photo and server-side GPS check)
--  CHANGES NOTHING: one DO block that always ends in an error ("084 TEST RESULTS ..."), so everything
--  rolls back, including the test people, shop, staff rows, codes, files, bucket and PIN counters.
--  Every line should start with PASS. Run as postgres, copy the error text back.
--  Section "body of 084" is a copy of supabase/migrations/084_clock_verifications.sql
--  (this file is built from docs/test-084.template.sql by scripts/build-migration-test.sh).
--  Output never shows real staff data or the shop position. Two calls at the same moment cannot be tested in
--  one block: scripts/test-clock-concurrent.sh does that on the local copy.
-- ============================================================
DO $test$
DECLARE
  c_real   constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_m      constant double precision := 1 / 111194.92664455873;  -- one metre north, in degrees
  c_own    uuid := gen_random_uuid();
  c_mgr    uuid := gen_random_uuid();
  c_cash   uuid := gen_random_uuid();
  c_other  uuid := gen_random_uuid();
  v_shop2  uuid;
  e_a      uuid;
  e_b      uuid;
  e_o      uuid;
  s_a      uuid;
  s_b      uuid;
  s_o      uuid;
  v_tests  uuid[];
  v_rows0  text;
  v_body   text;
  report   text := '';
  v_bad    text;
  v_r      text;
  v_c      jsonb;
  v_c2     jsonb;
  -- the test uses its own shop position (rolled back)
  v_lat    constant double precision := 14.5;
  v_lng    constant double precision := 106.5;
  v_n      int;
  v_att    public.attendance%ROWTYPE;
  v_today  date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_desc   jsonb := (SELECT jsonb_agg(round(g / 1000.0, 3)) FROM generate_series(1, 128) g);
BEGIN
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
  CREATE FUNCTION pg_temp.t_rows(p_staff uuid[]) RETURNS text LANGUAGE sql AS $f$
    SELECT concat_ws('|',
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.staff t WHERE NOT (t.id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t::text, ';' ORDER BY t.id)), '') FROM public.attendance t WHERE NOT (t.staff_id = ANY (p_staff))),
      (SELECT count(*) || ':' || COALESCE(md5(string_agg(t.id::text || t.name, ';' ORDER BY t.id)), '') FROM storage.objects t
         WHERE t.bucket_id <> 'clock-proofs' AND t.name <> '__084'))
  $f$;
  -- a code for one person, with the photo already uploaded by the phone (anon) unless p_photo is false
  CREATE FUNCTION pg_temp.t_code(p_user uuid, p_staff uuid, p_pin text, p_action text, p_photo boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql AS $f$
  DECLARE v jsonb; v_up text;
  BEGIN
    v := substr(pg_temp.t_run(p_user, format('SELECT public.clock_code_create(%L, %L, %L)', p_staff, p_pin, p_action)), 4)::jsonb;
    IF p_photo AND (v->>'success')::boolean THEN
      v_up := pg_temp.t_run(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', v->>'photo_path'));
      IF v_up <> 'ok:1' THEN RAISE EXCEPTION 'photo upload refused: %', v_up; END IF;
    END IF;
    RETURN v;
  END $f$;
  -- submits as the phone (anon); returns '<success> <result or error>'
  CREATE FUNCTION pg_temp.t_send(p_code text, p_lat text, p_lng text, p_acc text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v text := pg_temp.t_run(NULL, format('SELECT public.clock_code_submit(%L, %L, %L, %L)', p_code, p_lat, p_lng, p_acc));
  BEGIN
    IF v NOT LIKE 'ok:%' THEN RETURN v; END IF;
    RETURN (substr(v, 4)::jsonb->>'success') || ' ' || COALESCE(substr(v, 4)::jsonb->>'result', substr(v, 4)::jsonb->>'error');
  END $f$;
  CREATE FUNCTION pg_temp.t_reset(p_staff uuid) RETURNS void LANGUAGE sql AS $f$ DELETE FROM public.attendance WHERE staff_id = p_staff $f$;

  LOCK TABLE public.staff, public.attendance, storage.objects IN SHARE ROW EXCLUSIVE MODE;
  v_rows0 := pg_temp.t_rows('{}');

  -- ---- body of 084 ----
  v_body := $body$
__BODY__
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/084_clock_verifications.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '__MD5__' THEN
    RAISE EXCEPTION '084 TEST: the embedded 084 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', c_own,   'authenticated', 'authenticated', '__084own@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_mgr,   'authenticated', 'authenticated', '__084mgr@test.invalid',   now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_cash,  'authenticated', 'authenticated', '__084cash@test.invalid',  now(), now(), now()),
    ('00000000-0000-0000-0000-000000000000', c_other, 'authenticated', 'authenticated', '__084other@test.invalid', now(), now(), now());
  INSERT INTO public.shops (slug, name, plan, status) VALUES ('__084-' || c_own, '__084 other shop', 'free', 'active') RETURNING id INTO v_shop2;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES
    (c_real,  c_own,   '__084own@test.invalid',   'owner',   true),
    (c_real,  c_mgr,   '__084mgr@test.invalid',   'manager', true),
    (c_real,  c_cash,  '__084cash@test.invalid',  'cashier', true),
    (v_shop2, c_other, '__084other@test.invalid', 'owner',   true);
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__084 a', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_a;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (c_real, '__084 b', extensions.crypt('5678', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_b;
  INSERT INTO public.employees (shop_id, name, pin_hash, role, is_active)
    VALUES (v_shop2, '__084 o', extensions.crypt('1234', extensions.gen_salt('bf', 4)), 'cashier', true) RETURNING id INTO e_o;
  SELECT id INTO s_a FROM public.staff WHERE employee_id = e_a;
  SELECT id INTO s_b FROM public.staff WHERE employee_id = e_b;
  INSERT INTO public.staff (name, role, is_active, shop_id, employee_id) VALUES ('__084 o', 'cashier', true, v_shop2, e_o) RETURNING id INTO s_o;
  v_tests := ARRAY[s_a, s_b, s_o];
  UPDATE public.staff SET face_descriptor = v_desc WHERE id = ANY (v_tests);
  UPDATE public.staff SET scheduled_start_time = ((now() AT TIME ZONE 'Asia/Vientiane') - interval '30 minutes')::time WHERE id = s_a;
  INSERT INTO public.site_settings (key, value) VALUES ('shop_lat', '14.5'), ('shop_lng', ' 106.5 ')
    ON CONFLICT (key) DO UPDATE SET value = excluded.value;

  -- T1 clock in from the phone, 18 m away
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_bad := pg_temp.t_exp(c_cash, format('SELECT public.clock_code_status(%L)->>''state''', v_c->>'id'), 'ok:waiting')
    || pg_temp.t_exp(NULL, format('SELECT (public.clock_code_open(%L) - ''face_descriptor'' - ''photo_path'' - ''seconds_left'')::text', v_c->>'code'), 'ok:{"name": "__084 a", "action": "in", "name_th": null, "success": true}')
    || pg_temp.t_exp(NULL, format('SELECT (public.clock_code_open(%L)->>''seconds_left'')::int BETWEEN 110 AND 120', v_c->>'code'), 'ok:t%');
  v_r := pg_temp.t_send(v_c->>'code', (v_lat + 18 * c_m)::text, v_lng::text, '12');
  v_bad := v_bad || pg_temp.t_exp(c_cash, format('SELECT (public.clock_code_status(%L))::text', v_c->>'id'), 'ok:%"state": "done"%');
  SELECT * INTO v_att FROM public.attendance WHERE staff_id = s_a AND date = v_today;
  report := report || CASE WHEN v_bad = '' AND v_r = 'true ok' AND v_att.clock_in IS NOT NULL AND v_att.distance_meters = 18
      -- in the first half hour after midnight the start time falls on the day before
      AND (v_att.late_minutes = 30 AND v_att.status = 'late' OR (now() AT TIME ZONE 'Asia/Vientiane')::time < '00:30')
      AND v_att.clock_in_lat IS NULL AND length(v_c->>'code') = 32 AND (v_c->>'seconds_left')::int = 120
    THEN E'\nPASS T1 clock-in by phone: attendance written, distance 18 m worked out by the server, late minutes as before, kiosk sees it'
    ELSE E'\nFAIL T1 ' || v_r || ' ' || COALESCE(v_att.distance_meters::text, '-') || ' ' || COALESCE(v_att.late_minutes::text, '-') || v_bad END;

  -- T2 the same code again
  v_r := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  v_bad := pg_temp.t_exp(NULL, format('SELECT (public.clock_code_open(%L))::text', v_c->>'code'), 'ok:{"error": "CODE_USED", "success": false}');
  report := report || CASE WHEN v_r = 'false CODE_USED' AND v_bad = ''
    THEN E'\nPASS T2 a used code is refused and no longer gives out the face' ELSE E'\nFAIL T2 ' || v_r || v_bad END;

  -- T3 clock out; hours come back; a second clock-in / out that day gets no code
  v_bad := '';
  IF pg_temp.t_code(c_cash, s_a, '1234', 'in')->>'error' IS DISTINCT FROM 'ALREADY_CLOCKED_IN' THEN v_bad := v_bad || ' [second in]'; END IF;
  UPDATE public.attendance SET clock_in = now() - interval '90 minutes' WHERE staff_id = s_a AND date = v_today;
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'out');
  v_r := pg_temp.t_run(NULL, format('SELECT public.clock_code_submit(%L, %s, %s, 30)', v_c->>'code', v_lat, v_lng));
  IF pg_temp.t_code(c_cash, s_a, '1234', 'out')->>'error' IS DISTINCT FROM 'ALREADY_CLOCKED_OUT' THEN v_bad := v_bad || ' [second out]'; END IF;
  IF pg_temp.t_code(c_cash, s_b, '5678', 'out')->>'error' IS DISTINCT FROM 'NOT_CLOCKED_IN' THEN v_bad := v_bad || ' [out before in]'; END IF;
  report := report || CASE WHEN v_bad = '' AND (substr(v_r, 4)::jsonb->>'hours_worked')::numeric = 1.5
      AND EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_a AND date = v_today AND clock_out = now())
    THEN E'\nPASS T3 clock-out by code (1.5 h); in twice / out twice / out before in get no code' ELSE E'\nFAIL T3 ' || v_r || v_bad END;

  -- T4 expired after 2 minutes of server time
  PERFORM pg_temp.t_reset(s_a);
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  SELECT round(extract(epoch FROM (expires_at - clock_timestamp())))::int INTO v_n FROM public.clock_verifications WHERE id = (v_c->>'id')::uuid;
  UPDATE public.clock_verifications SET expires_at = clock_timestamp() WHERE id = (v_c->>'id')::uuid;
  v_r := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  v_bad := pg_temp.t_exp(c_cash, format('SELECT public.clock_code_status(%L)->>''state''', v_c->>'id'), 'ok:expired')
    || pg_temp.t_exp(NULL, format('SELECT (public.clock_code_open(%L))::text', v_c->>'code'), '%CODE_EXPIRED%');
  report := report || CASE WHEN v_n BETWEEN 118 AND 120 AND v_r = 'false CODE_EXPIRED' AND v_bad = ''
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_a)
    THEN E'\nPASS T4 an expired code (2 min, server clock) does nothing' ELSE E'\nFAIL T4 ' || v_r || ' ' || v_n || v_bad END;

  -- T5 a new code ends the one before it
  v_c  := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_c2 := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_r  := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  report := report || CASE WHEN v_r = 'false CODE_EXPIRED' AND v_c->>'code' <> v_c2->>'code'
    THEN E'\nPASS T5 one live code per person: a new one ends the old one' ELSE E'\nFAIL T5 ' || v_r END;

  -- T6 radius: 99 m passes, 101 m does not; the refusal uses the code up and writes no attendance
  v_r := pg_temp.t_send(v_c2->>'code', (v_lat + 101 * c_m)::text, v_lng::text, '5');
  v_bad := CASE WHEN EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_a) THEN ' [attendance written]' ELSE '' END;
  v_r := v_r || ', ' || pg_temp.t_send(v_c2->>'code', v_lat::text, v_lng::text, '5');
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_r := v_r || ', ' || pg_temp.t_send(v_c->>'code', v_lat::text, (v_lng + 99 * c_m / cos(radians(v_lat)))::text, '100');
  report := report || CASE WHEN v_bad = '' AND v_r = 'false out_of_range, false CODE_USED, true ok'
    THEN E'\nPASS T6 101 m refused (code used up, nothing written), 99 m with 100 m GPS error accepted' ELSE E'\nFAIL T6 ' || v_r || v_bad END;

  -- T7 GPS too coarse, missing or nonsense
  v_r := '';
  PERFORM pg_temp.t_reset(s_a);
  FOR v_c2 IN SELECT * FROM jsonb_array_elements('[["14.5","106.5","101"],["14.5","106.5",null],[null,null,null],["14.5","106.5","-1"],["14.5","106.5","NaN"],["NaN","NaN","5"],["Infinity","106.5","5"],["14.5","106.5","Infinity"]]') LOOP
    v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
    v_r := v_r || pg_temp.t_send(v_c->>'code', v_c2->>0, v_c2->>1, v_c2->>2) || ',';
  END LOOP;
  report := report || CASE WHEN v_r = repeat('false gps_inaccurate,', 8) AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_a)
    THEN E'\nPASS T7 GPS error 101 m / missing / negative / NaN / infinite readings are all refused' ELSE E'\nFAIL T7 ' || v_r END;

  -- T8 no photo, no clock-in; the code stays usable so the phone can send the photo again
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in', false);
  v_r := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5')
    || ', ' || pg_temp.t_run(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', v_c->>'photo_path'))
    || ', ' || pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  report := report || CASE WHEN v_r = 'false PHOTO_MISSING, ok:1, true ok'
    THEN E'\nPASS T8 a photo is required' ELSE E'\nFAIL T8 ' || v_r END;

  -- T9 wrong person / wrong shop / wrong PIN / made-up code
  v_bad := pg_temp.t_exp(c_other, format('SELECT public.clock_code_create(%L, ''1234'', ''in'')', s_b), 'E42501:%')
    || pg_temp.t_exp(c_cash, format('SELECT public.clock_code_create(%L, ''1234'', ''in'')', s_o), 'E42501:%')
    || pg_temp.t_exp(NULL, format('SELECT public.clock_code_create(%L, ''5678'', ''in'')', s_b), 'E42501:permission denied%')
    || pg_temp.t_exp(c_cash, format('SELECT (public.clock_code_create(%L, ''1234'', ''in''))::text', s_b), 'ok:%PIN_WRONG%')
    || pg_temp.t_exp(c_cash, format('SELECT public.clock_code_create(%L, ''5678'', ''x'')', s_b), 'E22023:%')
    || pg_temp.t_exp(c_other, format('SELECT public.clock_code_status(%L)', v_c->>'id'), 'E42501:%')
    || pg_temp.t_exp(NULL, format('SELECT public.clock_code_status(%L)', v_c->>'id'), 'E42501:permission denied%')
    || pg_temp.t_exp(NULL, 'SELECT (public.clock_code_open(''x''))::text', '%CODE_INVALID%')
    || pg_temp.t_exp(NULL, 'SELECT (public.clock_code_open(NULL))::text', '%CODE_INVALID%')
    || pg_temp.t_exp(NULL, 'SELECT (public.clock_code_submit(NULL, 14.5, 106.5, 5))::text', '%CODE_INVALID%');
  -- a code of b never touches a
  PERFORM pg_temp.t_reset(s_a);
  v_c := pg_temp.t_code(c_cash, s_b, '5678', 'in');
  v_r := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  report := report || CASE WHEN v_bad = '' AND v_r = 'true ok' AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_a)
      AND EXISTS (SELECT 1 FROM public.attendance WHERE staff_id = s_b AND clock_in IS NOT NULL)
    THEN E'\nPASS T9 other shop, other person, wrong PIN, made-up code and signed-out callers get nothing' ELSE E'\nFAIL T9 ' || v_r || v_bad END;

  -- T10 five wrong PINs lock code creation too (047 counter)
  FOR v_n IN 1..5 LOOP PERFORM pg_temp.t_run(c_cash, format('SELECT public.clock_code_create(%L, ''0000'', ''out'')', s_b)); END LOOP;
  v_bad := pg_temp.t_exp(c_cash, format('SELECT public.clock_code_create(%L, ''5678'', ''out'')', s_b), 'EP0001:PIN_LOCKED:%');
  report := report || CASE WHEN v_bad = ''
    THEN E'\nPASS T10 wrong PINs count towards the PIN lock' ELSE E'\nFAIL T10' || v_bad END;

  -- T11 no shop position, no registered face, switched-off staff
  UPDATE public.site_settings SET value = '' WHERE key = 'shop_lat';
  v_r := (pg_temp.t_code(c_cash, s_a, '1234', 'in')->>'error') || ',';
  UPDATE public.site_settings SET value = '95' WHERE key = 'shop_lat';
  v_r := v_r || (pg_temp.t_code(c_cash, s_a, '1234', 'in')->>'error') || ',';
  UPDATE public.site_settings SET value = '14.5' WHERE key = 'shop_lat';
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  DELETE FROM public.site_settings WHERE key = 'shop_lng';
  v_r := v_r || pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5') || ',';
  INSERT INTO public.site_settings (key, value) VALUES ('shop_lng', '106.5');
  v_r := v_r || (pg_temp.t_code(c_other, s_o, '1234', 'in')->>'error') || ',';
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  UPDATE public.staff SET is_active = false WHERE id = s_a;
  v_r := v_r || pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5') || ',';
  UPDATE public.staff SET is_active = true, face_descriptor = NULL WHERE id = s_a;
  v_r := v_r || (pg_temp.t_code(c_cash, s_a, '1234', 'in')->>'error');
  UPDATE public.staff SET face_descriptor = v_desc WHERE id = s_a;
  report := report || CASE WHEN v_r = 'SHOP_LOCATION_MISSING,SHOP_LOCATION_MISSING,false no_shop_location,SHOP_LOCATION_MISSING,false refused,FACE_NOT_REGISTERED'
      AND NOT EXISTS (SELECT 1 FROM public.attendance WHERE staff_id IN (s_a, s_o))
    THEN E'\nPASS T11 no / bad shop position, another shop''s position, no face, switched-off staff: refused' ELSE E'\nFAIL T11 ' || v_r END;

  -- T12 who reads the proofs: the owner only
  v_bad := pg_temp.t_exp(c_own, format('SELECT count(*) FROM public.clock_verifications WHERE staff_id = %L AND lat IS NOT NULL', s_b), 'ok:1')
    || pg_temp.t_exp(c_mgr, 'SELECT count(*) FROM public.clock_verifications', 'ok:0')
    || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM public.clock_verifications', 'ok:0')
    || pg_temp.t_exp(c_other, format('SELECT count(*) FROM public.clock_verifications WHERE staff_id = %L', s_b), 'ok:0')
    || pg_temp.t_exp(NULL, 'SELECT count(*) FROM public.clock_verifications', 'E42501:%')
    || pg_temp.t_exp(c_own, 'SELECT max(code_hash) FROM public.clock_verifications', 'E42501:%')
    || pg_temp.t_exp(c_own, 'UPDATE public.clock_verifications SET distance_m = 1', 'E42501:%')
    || pg_temp.t_exp(c_own, 'DELETE FROM public.clock_verifications', 'E42501:%')
    || pg_temp.t_exp(c_own, format('SELECT (count(*) > 0)::text FROM storage.objects WHERE bucket_id = ''clock-proofs'' AND name LIKE %L', s_b || '/%'), 'ok:true')
    || pg_temp.t_exp(c_mgr, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''clock-proofs''', 'ok:0')
    || pg_temp.t_exp(c_cash, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''clock-proofs''', 'ok:0')
    || pg_temp.t_exp(c_other, format('SELECT count(*) FROM storage.objects WHERE bucket_id = ''clock-proofs'' AND name LIKE %L', s_b || '/%'), 'ok:0')
    || pg_temp.t_exp(NULL, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''clock-proofs''', 'ok:0')
    || CASE WHEN (SELECT public FROM storage.buckets WHERE id = 'clock-proofs') THEN ' [bucket is public]' ELSE '' END;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T12 photo, position and GPS error: the owner of the shop only, read only' ELSE E'\nFAIL T12' || v_bad END;

  -- T13 uploads: only the one file of a live code, no overwrite / delete, other buckets as before
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_bad := pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', s_a || '/x.jpg'), 'E42501:%')
    || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', s_a || '/x.jpg'), 'E42501:%')
    || pg_temp.t_exp(NULL, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', v_c->>'photo_path'), 'E23505:%')
    || pg_temp.t_exp(NULL, 'UPDATE storage.objects SET name = ''z'' WHERE bucket_id = ''clock-proofs''', 'ok:0')
    || pg_temp.t_exp(c_own, 'UPDATE storage.objects SET name = ''z'' WHERE bucket_id = ''clock-proofs''', 'ok:0')
    || pg_temp.t_exp(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''site-assets'', ''__084'')', 'ok:1')
    || pg_temp.t_exp(NULL, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''staff-photos'', ''attendance/x/__084'')', 'E42501:%');
  UPDATE public.clock_verifications SET expires_at = clock_timestamp() WHERE id = (v_c->>'id')::uuid;
  v_bad := v_bad || CASE WHEN public.clock_proof_path_open(v_c->>'photo_path') THEN ' [expired path open]' ELSE '' END;
  -- the kiosk with its own camera uploads signed in
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in', false);
  v_bad := v_bad || pg_temp.t_exp(c_cash, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''clock-proofs'', %L)', v_c->>'photo_path'), 'ok:1')
    || pg_temp.t_exp(c_cash, format('SELECT public.clock_code_submit(%L, 14.5, 106.5, 5)->>''result''', v_c->>'code'), 'ok:ok');
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS T13 uploads only to the live code''s own path (phone and signed-in kiosk); no overwrite' ELSE E'\nFAIL T13' || v_bad END;

  -- T14 leave / absent row written before: clock-in fills it like 082 did
  PERFORM pg_temp.t_reset(s_a);
  INSERT INTO public.attendance (staff_id, date, status, leave_type) VALUES (s_a, v_today, 'leave', 'sick');
  v_c := pg_temp.t_code(c_cash, s_a, '1234', 'in');
  v_r := pg_temp.t_send(v_c->>'code', v_lat::text, v_lng::text, '5');
  SELECT * INTO v_att FROM public.attendance WHERE staff_id = s_a AND date = v_today;
  report := report || CASE WHEN v_r = 'true ok' AND v_att.leave_type IS NULL AND v_att.status IN ('present', 'late') AND v_att.clock_in = now()
    THEN E'\nPASS T14 an existing leave / absent row of today becomes the clock-in' ELSE E'\nFAIL T14 ' || v_r END;

  -- T15 helpers are not callable from outside
  SELECT string_agg(p.oid::regprocedure::text, ' ') INTO v_bad FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('clock_shop_location', 'clock_refusal', 'clock_outcome')
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  report := report || CASE WHEN v_bad IS NULL THEN E'\nPASS T15 the helpers (one knows the shop position) are not callable from outside' ELSE E'\nFAIL T15 ' || v_bad END;

  -- T16 running it twice changes nothing; rows that were there are unchanged
  BEGIN EXECUTE v_body; v_bad := ''; EXCEPTION WHEN OTHERS THEN v_bad := SQLERRM; END;
  v_r := pg_temp.t_rows(v_tests);
  report := report || CASE WHEN v_bad = '' AND v_r = v_rows0
    THEN E'\nPASS T16 second run harmless; existing staff, attendance and files unchanged' ELSE E'\nFAIL T16 ' || v_bad || ' ' || v_rows0 || ' -> ' || v_r END;

  RAISE EXCEPTION '084 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
