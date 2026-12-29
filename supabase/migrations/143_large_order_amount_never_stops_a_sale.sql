-- 143: an empty or wrongly written "large order" amount no longer stops every sale.
-- The trigger read the amount as a number inside the sale, also with the message switched off: '' or '500,000' raised an
-- error and the paid bill was undone. Only this function changes. Undo: rollback-143.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.trg_fn_large_order_telegram()')) IS DISTINCT FROM 'e0bf48744493061a1e438b531af3e759' THEN
    RAISE EXCEPTION '143: trg_fn_large_order_telegram on this database is not the version this was written for, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.trg_fn_large_order_telegram()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_notify TEXT; v_threshold NUMERIC;
BEGIN
  IF NEW.status = 'paid' AND (OLD.status IS NULL OR OLD.status <> 'paid') THEN
    -- 143: this runs inside the sale, so an error here would undo a bill the guest has paid
    BEGIN
      SELECT value INTO v_notify FROM site_settings WHERE key = 'telegram_notify_large_order';
      IF v_notify = 'true' THEN
        -- whole kip only: '500,000' or an empty box is not an amount, and then the usual 500,000 counts
        SELECT CASE WHEN value ~ '^[0-9]{1,15}$' THEN value::NUMERIC END INTO v_threshold
          FROM site_settings WHERE key = 'telegram_large_order_threshold';
        IF COALESCE(NEW.total_lak, 0) >= COALESCE(v_threshold, 500000) THEN
          PERFORM notify_telegram(
            '🎉 <b>ออเดอร์ใหญ่!</b>' || chr(10) ||
            'ยอด: ' || to_char(NEW.total_lak, 'FM999,999,999') || ' ₭',
            'large_order'
          );
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'large order message not sent for order %: % (%)', NEW.id, SQLERRM, SQLSTATE;
    END;
  END IF;
  RETURN NEW;
END;$function$;

COMMIT;
