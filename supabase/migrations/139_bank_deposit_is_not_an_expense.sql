-- 139: money taken from the drawer to the bank, or kept by the owner, is not a cost.
-- A paid-out with the category 'ฝากธนาคาร / เจ้าของเก็บ' lowers the expected cash like any other (cash_session_compute is
-- untouched) but writes no cash_flow row. Rows already saved are not changed.
-- The POS saves it only through cash_deposit_add, which exists only once 139 is installed: without 139 the call is not
-- found and nothing is saved, instead of the 073 trigger booking the deposit as an expense.
-- Run BEFORE the POS version that offers the category. Undo: rollback-139.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.trg_fn_paid_out_to_cashflow()')) IS DISTINCT FROM 'cdfae5407f1f37f1a7c7a7b952d34a35' THEN
    RAISE EXCEPTION '139: trg_fn_paid_out_to_cashflow on this database is not the version this was written for, nothing changed';
  END IF;
  IF to_regprocedure('public.cash_movement_add(uuid, text, text, numeric, text, text, uuid)') IS NULL THEN
    RAISE EXCEPTION '139: cash_movement_add of migration 123 is missing, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.trg_fn_paid_out_to_cashflow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind = 'paid_out' AND NEW.voided_at IS NULL AND NEW.category <> 'ฝากธนาคาร / เจ้าของเก็บ' THEN
      INSERT INTO public.cash_flow (type, category, amount_lak, description, reference_id, payment_method, date, shop_id)
      VALUES ('expense',
              CASE WHEN NEW.category IN ('ซื้อน้ำแข็ง', 'ซื้อนม/วัตถุดิบ') THEN 'วัตถุดิบ' ELSE 'อื่นๆ' END,
              NEW.amount_lak, 'จ่ายออกจากลิ้นชัก: ' || NEW.category || COALESCE(' · ' || NEW.note, ''),
              NEW.id, 'cash', (NEW.created_at AT TIME ZONE 'Asia/Vientiane')::date, NEW.shop_id);
    END IF;
  ELSIF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN
    DELETE FROM public.cash_flow WHERE reference_id = NEW.id AND type = 'expense';
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION public.trg_fn_paid_out_to_cashflow() FROM PUBLIC, anon, authenticated;

-- who may call it, the PIN, the open shift and the repeat check are all cash_movement_add's
CREATE FUNCTION public.cash_deposit_add(p_shop_id uuid, p_pin text, p_amount numeric, p_note text, p_request_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
  SELECT public.cash_movement_add(p_shop_id, p_pin, 'paid_out', p_amount, 'ฝากธนาคาร / เจ้าของเก็บ', p_note, p_request_id)
$fn$;
REVOKE ALL ON FUNCTION public.cash_deposit_add(uuid, text, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cash_deposit_add(uuid, text, numeric, text, uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
