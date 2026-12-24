-- 095: problems the staff report from the POS. Only adds a table and one function.
-- Run BEFORE the website that uses it, inside one transaction.
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.pos_reports (
  id          uuid        PRIMARY KEY,
  shop_id     uuid        NOT NULL REFERENCES public.shops(id),
  number      integer     NOT NULL,
  kind        text        NOT NULL CHECK (kind IN ('print', 'pay', 'cash', 'menu', 'slow', 'other')),
  can_sell    boolean     NOT NULL,
  note        text        CHECK (char_length(note) <= 1000),
  info        jsonb       NOT NULL DEFAULT '{}',
  employee_id uuid        REFERENCES public.employees(id) ON DELETE SET NULL,
  reported_at timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  status      text        NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done')),
  -- what was found and done, written by whoever fixed it
  answer      text,
  UNIQUE (shop_id, number)
);
ALTER TABLE public.pos_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_reports FROM PUBLIC, anon, authenticated, service_role;
-- /admin reads and closes them through the website's own server
GRANT SELECT, UPDATE ON public.pos_reports TO service_role;

-- Saves a report once per id and returns its number. The POS keeps a report until it gets the number.
CREATE FUNCTION public.pos_report_submit(
  p_shop_id uuid, p_id uuid, p_kind text, p_can_sell boolean, p_note text, p_info jsonb, p_employee_id uuid, p_reported_at timestamptz
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_number integer;
  v_name   text;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager', 'cashier']);
  -- one report at a time per shop: the number is the next one, and the same report cannot be saved twice
  PERFORM pg_advisory_xact_lock(hashtextextended('pos_report:' || p_shop_id, 0));

  SELECT number INTO v_number FROM public.pos_reports WHERE id = p_id AND shop_id = p_shop_id;
  IF FOUND THEN RETURN v_number; END IF;

  IF (SELECT count(*) FROM public.pos_reports WHERE shop_id = p_shop_id AND created_at > now() - INTERVAL '1 hour') >= 30 THEN
    RAISE EXCEPTION 'TOO_MANY_REPORTS';
  END IF;

  SELECT COALESCE(max(number), 0) + 1 INTO v_number FROM public.pos_reports WHERE shop_id = p_shop_id;
  INSERT INTO public.pos_reports (id, shop_id, number, kind, can_sell, note, info, employee_id, reported_at)
  VALUES (p_id, p_shop_id, v_number, p_kind, p_can_sell, NULLIF(left(btrim(p_note), 1000), ''),
          CASE WHEN jsonb_typeof(p_info) = 'object' AND octet_length(p_info::text) <= 4000 THEN p_info ELSE '{}' END,
          (SELECT id FROM public.employees WHERE id = p_employee_id AND shop_id = p_shop_id),
          -- a device clock may be wrong
          LEAST(COALESCE(p_reported_at, now()), now()));

  -- the note stays out of the chat: staff may have typed a customer's name
  v_name := CASE p_kind WHEN 'print' THEN 'พิมพ์ไม่ออก' WHEN 'pay' THEN 'รับเงินไม่ได้' WHEN 'cash' THEN 'ยอดเงินไม่ตรง'
                        WHEN 'menu' THEN 'เมนูหรือราคาผิด' WHEN 'slow' THEN 'ช้าหรือค้าง' ELSE 'เรื่องอื่น' END;
  PERFORM public.cash_notify(CASE WHEN p_can_sell THEN '' ELSE 'ขายต่อไม่ได้! ' END
    || 'พนักงานแจ้งปัญหา POS เรื่องที่ ' || v_number || ': ' || v_name || E'\nดูที่ alancoffeetravel.com/admin แท็บข้อความ');
  RETURN v_number;
END
$function$;
REVOKE ALL ON FUNCTION public.pos_report_submit(uuid, uuid, text, boolean, text, jsonb, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_report_submit(uuid, uuid, text, boolean, text, jsonb, uuid, timestamptz) TO authenticated;
