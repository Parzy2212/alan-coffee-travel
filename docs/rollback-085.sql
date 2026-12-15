-- Emergency undo of 085: brings back the 082 clock functions (same bodies and rights), and with them the hole 085 closes.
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
REVOKE ALL ON FUNCTION public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clock_out_with_pin(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_out_with_pin(uuid, text, text) TO authenticated;
