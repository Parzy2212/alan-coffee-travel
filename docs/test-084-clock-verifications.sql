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
-- ============================================================
--  084 — clock in / out confirmed with a one-time code: face photo + GPS, checked on the server
--
--  Why: the shop PC has no camera, and clock_in_with_pin (082) stores whatever distance the browser sends.
--  Owner decisions 2026-12-10: at most 100 m from the shop, else no clock-in / out; a GPS reading that may be
--  off by more than 100 m is refused too; the owner corrects the time afterwards if needed.
--
--  One path for both devices:
--    clock_code_create  (kiosk, signed-in shop account + staff PIN) -> one-time code, 2 minutes, server clock
--    clock_code_open    (phone, not signed in, code from the QR)    -> who / what, and the face to match
--    photo upload       (private bucket clock-proofs, only the path of a live code)
--    clock_code_submit  (phone, or the kiosk itself when it has a camera) -> distance worked out here,
--                        code used up whatever the outcome, attendance written only when it passes
--    clock_code_status  (kiosk) -> outcome, asked every 2 s
--  Known limit: the face match itself runs in the browser (as before); the photo is kept so the owner can check.
--
--  Additive: no existing function, policy or row changes, so the pages online today keep working. The old
--  functions (clock_in_with_pin / clock_out_with_pin) are removed by 085, after the new pages are deployed.
-- ============================================================

-- 0) built on 082's helpers
DO $chk$
DECLARE
  v_f text;
  v_m text;
BEGIN
  FOR v_f, v_m IN VALUES
    ('public.my_staff_ids(text[])', 'a55eab6da7f5d59274215db8ae831397'),
    ('public.staff_pin_check(uuid,text)', '27bd2cc5656416e96773c3384002826d')
  LOOP
    IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(v_f)) IS DISTINCT FROM v_m THEN
      RAISE EXCEPTION '084: % is not the expected one, nothing changed', v_f;
    END IF;
  END LOOP;
END
$chk$;

-- 1) one row per code; after use it is the proof the owner can look at
CREATE TABLE IF NOT EXISTS public.clock_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash   text NOT NULL UNIQUE,
  staff_id    uuid NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  action      text NOT NULL CHECK (action IN ('in', 'out')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  photo_path  text NOT NULL,
  used_at     timestamptz,
  result      text CHECK (result IN ('ok', 'out_of_range', 'gps_inaccurate', 'no_shop_location', 'refused')),
  lat         double precision,
  lng         double precision,
  accuracy_m  double precision,
  distance_m  double precision,
  CHECK ((used_at IS NULL) = (result IS NULL))
);
CREATE INDEX IF NOT EXISTS clock_verifications_staff_idx ON public.clock_verifications (staff_id, created_at DESC);
ALTER TABLE public.clock_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clock_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, staff_id, action, created_at, expires_at, photo_path, used_at, result, lat, lng, accuracy_m, distance_m)
  ON public.clock_verifications TO authenticated;
DROP POLICY IF EXISTS clock_verifications_owner_select ON public.clock_verifications;
CREATE POLICY clock_verifications_owner_select ON public.clock_verifications FOR SELECT TO authenticated
  USING (staff_id IN (SELECT public.my_staff_ids(ARRAY['owner'])));

-- 2) shop position of a staff member's shop. site_settings is the real shop's only (pinned like 051 / 052):
--    any other shop has no position, so its staff cannot clock in with someone else's.
CREATE OR REPLACE FUNCTION public.clock_shop_location(p_staff_id uuid, OUT lat double precision, OUT lng double precision)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_number constant text := '^\s*-?[0-9]{1,3}(\.[0-9]+)?\s*$';
  v_lat text;
  v_lng text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.staff s
                 WHERE s.id = p_staff_id AND s.shop_id = '9afdd9eb-728d-4e36-8077-492c92dbef30'::uuid) THEN
    RETURN;
  END IF;
  SELECT value INTO v_lat FROM public.site_settings WHERE key = 'shop_lat';
  SELECT value INTO v_lng FROM public.site_settings WHERE key = 'shop_lng';
  IF v_lat ~ c_number AND v_lng ~ c_number
     AND abs(v_lat::double precision) <= 90 AND abs(v_lng::double precision) <= 180 THEN
    lat := v_lat::double precision;
    lng := v_lng::double precision;
  END IF;
END;
$$;

-- 3) why this person cannot clock in / out right now; NULL = can
CREATE OR REPLACE FUNCTION public.clock_refusal(p_staff_id uuid, p_action text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.staff WHERE id = p_staff_id AND is_active IS TRUE) THEN 'STAFF_INACTIVE'
    WHEN p_action = 'in'  AND a.clock_in IS NOT NULL THEN 'ALREADY_CLOCKED_IN'
    WHEN p_action = 'out' AND a.clock_in IS NULL THEN 'NOT_CLOCKED_IN'
    WHEN p_action = 'out' AND a.clock_out IS NOT NULL THEN 'ALREADY_CLOCKED_OUT'
  END
  FROM (SELECT 1) one
  LEFT JOIN public.attendance a ON a.staff_id = p_staff_id AND a.date = (now() AT TIME ZONE 'Asia/Vientiane')::date;
$$;

-- 4) outcome as the screens show it (the staff member's own distance and GPS error, no coordinates)
CREATE OR REPLACE FUNCTION public.clock_outcome(p_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'result', v.result,
    'action', v.action,
    'time', v.used_at,
    'distance_m', round(v.distance_m::numeric),
    'accuracy_m', round(v.accuracy_m::numeric),
    'hours_worked', CASE WHEN v.result = 'ok' AND v.action = 'out' THEN
      (SELECT round(extract(epoch FROM (a.clock_out - a.clock_in)) / 3600.0, 2) FROM public.attendance a
       WHERE a.staff_id = v.staff_id AND a.date = (v.used_at AT TIME ZONE 'Asia/Vientiane')::date) END)
  FROM public.clock_verifications v WHERE v.id = p_id;
$$;

-- 5) kiosk: PIN -> code
CREATE OR REPLACE FUNCTION public.clock_code_create(p_staff_id uuid, p_pin text, p_action text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  c_seconds constant int := 120;
  v_ok    boolean;
  v_lock  int;
  v_lat   double precision;
  v_error text;
  v_id    uuid := gen_random_uuid();
  v_code  text := encode(gen_random_bytes(16), 'hex');
  v_path  text := p_staff_id::text || '/' || v_id::text || '.jpg';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x WHERE x = p_staff_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can clock in or out' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'p_action must be in or out' USING ERRCODE = '22023';
  END IF;
  -- also holds the per-person lock of staff_pin_check, so two kiosks cannot both leave a live code
  SELECT c.ok, c.locked_seconds INTO v_ok, v_lock FROM public.staff_pin_check(p_staff_id, p_pin) c;
  IF NOT v_ok THEN
    RETURN jsonb_build_object('success', false, 'error', 'PIN_WRONG', 'locked_seconds', v_lock);
  END IF;

  v_error := public.clock_refusal(p_staff_id, p_action);
  IF v_error IS NULL AND NOT EXISTS (SELECT 1 FROM public.staff
       WHERE id = p_staff_id AND jsonb_typeof(face_descriptor) = 'array' AND jsonb_array_length(face_descriptor) = 128) THEN
    v_error := 'FACE_NOT_REGISTERED';
  END IF;
  IF v_error IS NULL THEN
    SELECT l.lat INTO v_lat FROM public.clock_shop_location(p_staff_id) l;
    IF v_lat IS NULL THEN v_error := 'SHOP_LOCATION_MISSING'; END IF;
  END IF;
  IF v_error IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', v_error);
  END IF;

  UPDATE public.clock_verifications SET expires_at = now()
  WHERE staff_id = p_staff_id AND used_at IS NULL AND expires_at > now();
  INSERT INTO public.clock_verifications (id, code_hash, staff_id, action, expires_at, photo_path)
  VALUES (v_id, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), p_staff_id, p_action,
          clock_timestamp() + make_interval(secs => c_seconds), v_path);
  RETURN jsonb_build_object('success', true, 'id', v_id, 'code', v_code, 'photo_path', v_path, 'seconds_left', c_seconds);
END;
$$;

-- 6) phone: what the code is for. The face numbers go only to the holder of a live code (the match runs there).
CREATE OR REPLACE FUNCTION public.clock_code_open(p_code text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.clock_verifications%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.clock_verifications WHERE code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_INVALID');
  ELSIF v.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_USED');
  ELSIF v.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_EXPIRED');
  END IF;
  RETURN (SELECT jsonb_build_object('success', true, 'action', v.action, 'name', s.name, 'name_th', s.name_th,
                                    'face_descriptor', s.face_descriptor, 'photo_path', v.photo_path,
                                    'seconds_left', ceil(extract(epoch FROM (v.expires_at - clock_timestamp()))))
          FROM public.staff s WHERE s.id = v.staff_id);
END;
$$;

-- 7) phone or kiosk: the decision. Nothing but the raw GPS reading is taken from the caller.
CREATE OR REPLACE FUNCTION public.clock_code_submit(p_code text, p_lat double precision, p_lng double precision, p_accuracy double precision)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_max_distance constant int := 100;
  c_max_error    constant int := 100;
  v          public.clock_verifications%ROWTYPE;
  v_today    date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_shop     record;
  v_distance double precision;
  v_result   text;
  v_sched    time;
  v_late     int := 0;
  v_rows     int;
BEGIN
  -- the second of two simultaneous calls waits here and then sees used_at
  SELECT * INTO v FROM public.clock_verifications
  WHERE code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_INVALID');
  ELSIF v.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_USED');
  ELSIF v.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('success', false, 'error', 'CODE_EXPIRED');
  ELSIF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'clock-proofs' AND name = v.photo_path) THEN
    RETURN jsonb_build_object('success', false, 'error', 'PHOTO_MISSING');
  END IF;

  SELECT * INTO v_shop FROM public.clock_shop_location(v.staff_id);
  -- IS NOT TRUE: a missing reading or NaN must not pass
  IF (p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180 AND p_accuracy BETWEEN 0 AND c_max_error) IS NOT TRUE THEN
    v_result := 'gps_inaccurate';
  ELSIF v_shop.lat IS NULL THEN
    v_result := 'no_shop_location';
  ELSE
    v_distance := 2 * 6371000 * asin(least(1, sqrt(
      power(sin(radians(p_lat - v_shop.lat) / 2), 2)
      + cos(radians(v_shop.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_shop.lng) / 2), 2))));
    IF v_distance > c_max_distance THEN
      v_result := 'out_of_range';
    ELSIF public.clock_refusal(v.staff_id, v.action) IS NOT NULL THEN
      v_result := 'refused';
    ELSE
      v_result := 'ok';
    END IF;
  END IF;

  IF v_result = 'ok' AND v.action = 'in' THEN
    -- the scheduled start is a Laos wall-clock time
    SELECT scheduled_start_time INTO v_sched FROM public.staff WHERE id = v.staff_id;
    IF v_sched IS NOT NULL THEN
      v_late := greatest(0, floor(extract(epoch FROM (now() - ((v_today + v_sched) AT TIME ZONE 'Asia/Vientiane'))) / 60)::int);
    END IF;
    INSERT INTO public.attendance AS t (staff_id, date, clock_in, scheduled_start, late_minutes, status, distance_meters)
    VALUES (v.staff_id, v_today, now(), v_sched, v_late, CASE WHEN v_late > 0 THEN 'late' ELSE 'present' END, round(v_distance::numeric))
    ON CONFLICT (staff_id, date) DO UPDATE
      SET clock_in        = excluded.clock_in,
          scheduled_start = excluded.scheduled_start,
          late_minutes    = excluded.late_minutes,
          status          = excluded.status,
          leave_type      = NULL,
          distance_meters = excluded.distance_meters
      WHERE t.clock_in IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  ELSIF v_result = 'ok' THEN
    UPDATE public.attendance SET clock_out = now()
    WHERE staff_id = v.staff_id AND date = v_today AND clock_in IS NOT NULL AND clock_out IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  END IF;
  IF v_rows = 0 THEN v_result := 'refused'; END IF;

  -- NaN / infinity cannot be rounded for the screens
  UPDATE public.clock_verifications
  SET used_at = now(), result = v_result, distance_m = v_distance,
      lat = CASE WHEN p_lat BETWEEN -90 AND 90 THEN p_lat END,
      lng = CASE WHEN p_lng BETWEEN -180 AND 180 THEN p_lng END,
      accuracy_m = CASE WHEN p_accuracy BETWEEN 0 AND 1e8 THEN p_accuracy END
  WHERE id = v.id;
  RETURN jsonb_build_object('success', v_result = 'ok') || public.clock_outcome(v.id);
END;
$$;

-- 8) kiosk: has the phone finished?
CREATE OR REPLACE FUNCTION public.clock_code_status(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.clock_verifications%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.clock_verifications WHERE id = p_id;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.my_staff_ids(ARRAY['owner', 'manager', 'cashier']) x WHERE x = v.staff_id) THEN
    RAISE EXCEPTION 'Only staff of this shop can read this code' USING ERRCODE = '42501';
  END IF;
  IF v.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('state', 'done') || public.clock_outcome(v.id);
  ELSIF v.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('state', 'expired');
  END IF;
  RETURN jsonb_build_object('state', 'waiting');
END;
$$;

-- 9) photos: private bucket. Anyone holding a live code may add that code's one file; only the owner reads.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('clock-proofs', 'clock-proofs', false, 1048576, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.clock_proof_path_open(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.clock_verifications
                 WHERE photo_path = p_name AND used_at IS NULL AND expires_at > clock_timestamp());
$$;

DROP POLICY IF EXISTS clock_proofs_insert ON storage.objects;
CREATE POLICY clock_proofs_insert ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'clock-proofs' AND public.clock_proof_path_open(name));
DROP POLICY IF EXISTS clock_proofs_owner_select ON storage.objects;
CREATE POLICY clock_proofs_owner_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'clock-proofs'
         AND split_part(name, '/', 1) IN (SELECT x::text FROM public.my_staff_ids(ARRAY['owner']) x));
-- the old "Public Access ..." policies give anon every bucket, so restrictive ones keep it out of this one (as 082)
DROP POLICY IF EXISTS clock_proofs_anon_insert ON storage.objects;
CREATE POLICY clock_proofs_anon_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon
  WITH CHECK (bucket_id IS DISTINCT FROM 'clock-proofs' OR public.clock_proof_path_open(name));
DROP POLICY IF EXISTS clock_proofs_no_anon_select ON storage.objects;
CREATE POLICY clock_proofs_no_anon_select ON storage.objects AS RESTRICTIVE FOR SELECT TO anon
  USING (bucket_id IS DISTINCT FROM 'clock-proofs');
DROP POLICY IF EXISTS clock_proofs_no_anon_update ON storage.objects;
CREATE POLICY clock_proofs_no_anon_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon
  USING (bucket_id IS DISTINCT FROM 'clock-proofs') WITH CHECK (bucket_id IS DISTINCT FROM 'clock-proofs');
DROP POLICY IF EXISTS clock_proofs_no_anon_delete ON storage.objects;
CREATE POLICY clock_proofs_no_anon_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon
  USING (bucket_id IS DISTINCT FROM 'clock-proofs');

-- 10) who may call what
REVOKE ALL ON FUNCTION public.clock_shop_location(uuid), public.clock_refusal(uuid, text), public.clock_outcome(uuid),
  public.clock_code_create(uuid, text, text), public.clock_code_open(text),
  public.clock_code_submit(text, double precision, double precision, double precision),
  public.clock_code_status(uuid), public.clock_proof_path_open(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clock_code_create(uuid, text, text), public.clock_code_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_code_open(text), public.clock_proof_path_open(text),
  public.clock_code_submit(text, double precision, double precision, double precision) TO anon, authenticated;
$body$;
  -- md5 gate: the copy above must be exactly supabase/migrations/084_clock_verifications.sql (LF)
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '384264e492404e63f85417b8c12f8699' THEN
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
