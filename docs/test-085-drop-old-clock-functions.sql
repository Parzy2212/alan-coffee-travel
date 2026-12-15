-- ============================================================
--  Test for migration 085 (old clock functions removed). CHANGES NOTHING: one DO block ending in an error
--  ("085 TEST RESULTS ..."). Run after 084. Every line should start with PASS.
-- ============================================================
DO $test$
DECLARE
  report   text := '';
  v_st     text;
  v_bad    text;
  v_before int;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT count(*) INTO v_before FROM public.attendance;
  IF to_regprocedure('public.clock_code_submit(text,double precision,double precision,double precision)') IS NULL THEN
    RAISE EXCEPTION '085 TEST: run 084 first';
  END IF;
  DROP FUNCTION IF EXISTS public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric);
  DROP FUNCTION IF EXISTS public.clock_out_with_pin(uuid, text, text);

  -- T1 the old calls, clock-in with a made-up distance of 0 m
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.clock_in_with_pin(gen_random_uuid(), '1234', 14.5, 106.5, NULL::text, 0);
    v_st := 'worked';
  EXCEPTION WHEN OTHERS THEN v_st := SQLSTATE;
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.clock_out_with_pin(gen_random_uuid(), '1234', NULL::text);
    v_st := v_st || ' worked';
  EXCEPTION WHEN OTHERS THEN v_st := v_st || ' ' || SQLSTATE;
  END;
  RESET ROLE;
  report := report || CASE WHEN v_st = '42883 42883' THEN E'\nPASS T1 the old clock-in (made-up distance) and clock-out (no position) no longer exist' ELSE E'\nFAIL T1 ' || v_st END;

  -- T2 nobody but the server writes attendance, apart from the owner's corrections (082)
  SELECT string_agg(p.oid::regprocedure::text, ' ') INTO v_bad FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?attendance'
    AND p.proname NOT IN ('clock_code_submit', 'decide_leave_request')
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  report := report || CASE WHEN v_bad IS NULL
      AND NOT has_table_privilege('anon', 'public.attendance', 'INSERT, UPDATE, DELETE')
      AND (SELECT string_agg(policyname, ',' ORDER BY policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance' AND cmd <> 'SELECT')
          = 'attendance_owner_delete,attendance_owner_insert,attendance_owner_update'
    THEN E'\nPASS T2 no other way to write a clock time (the owner''s corrections only)' ELSE E'\nFAIL T2 ' || COALESCE(v_bad, 'a policy or grant on attendance') END;

  -- T3 nothing in the database still calls the removed functions
  report := report || CASE WHEN NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~ 'clock_(in|out)_with_pin')
      AND (SELECT count(*) FROM public.attendance) = v_before
    THEN E'\nPASS T3 nothing in the database used them; attendance rows unchanged' ELSE E'\nFAIL T3' END;
  RAISE EXCEPTION '085 TEST RESULTS (all rolled back, nothing changed):%', report;
END
$test$;
