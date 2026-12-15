-- Read-only check before migration 085 (drop the old clock in / out functions). Changes nothing.
-- Every "_ok" column should be true. Also needed, and not visible from here: the new pages are deployed.
SELECT
  to_regprocedure('public.clock_code_submit(text,double precision,double precision,double precision)') IS NOT NULL AS ran_084_ok,
  -- the bodies docs/rollback-085.sql puts back are the live ones
  (SELECT count(*) = 2 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    AND proname IN ('clock_in_with_pin', 'clock_out_with_pin')
    AND md5(replace(prosrc, E'\r', '')) IN ('174309e1781488e6f2ffd3e62a8a491b', '0049f5e01f7335e395cb17c88d8856cb'))                                                  AS old_functions_as_expected_ok,
  NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    AND proname NOT IN ('clock_in_with_pin', 'clock_out_with_pin')
    AND prosrc ~ 'clock_(in|out)_with_pin')                                                                        AS nothing_else_calls_them_ok,
  (SELECT count(*) FROM public.clock_verifications WHERE result = 'ok')                                            AS clocked_the_new_way;
