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
