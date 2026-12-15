-- ============================================================
--  085 — remove the old clock in / out functions (082)
--  clock_in_with_pin stored any distance the caller sent and clock_out_with_pin asked for no position at all, so
--  they would be a way round 084. Run only after the pages using clock_code_* (084) are deployed: a page opened
--  before that deploy cannot clock in / out until it is reloaded. Undo: docs/rollback-085.sql.
-- ============================================================
DO $chk$
BEGIN
  IF to_regprocedure('public.clock_code_submit(text,double precision,double precision,double precision)') IS NULL THEN
    RAISE EXCEPTION '085: run 084 first, nothing changed';
  END IF;
END
$chk$;
DROP FUNCTION IF EXISTS public.clock_in_with_pin(uuid, text, numeric, numeric, text, numeric);
DROP FUNCTION IF EXISTS public.clock_out_with_pin(uuid, text, text);
