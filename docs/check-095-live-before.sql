-- Read-only check before migration 095. Every column should be true.
SELECT to_regclass('public.pos_reports') IS NULL AS table_is_new_ok,
  NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'pos_report_submit') AS function_is_new_ok,
  to_regprocedure('public.require_shop_staff(uuid,text[])') IS NOT NULL AS staff_check_ok,
  to_regprocedure('public.cash_notify(text)') IS NOT NULL AS telegram_ok;
