-- ============================================================
--  Test for migration 095 (problem reports from the POS)
--  CHANGES NOTHING: one DO block that always ends in an error ("095 TEST RESULTS ..."), so everything rolls back.
--  Telegram is replaced by a stub in the block. Every line should start with PASS. Run as postgres.
--  Built from docs/test-095.template.sql by scripts/build-migration-test.sh.
-- ============================================================
DO $test$
DECLARE
  c_real constant uuid := '9afdd9eb-728d-4e36-8077-492c92dbef30';
  c_cash uuid := gen_random_uuid(); c_view uuid := gen_random_uuid(); c_out uuid := gen_random_uuid();
  c_r1 uuid := gen_random_uuid(); c_r2 uuid := gen_random_uuid(); c_shop2 uuid; c_emp uuid; c_emp2 uuid;
  v_body text; report text := ''; v text; v2 text; v_bad text; v_n int; r record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE FUNCTION pg_temp.t_run(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
  DECLARE v_res text; v_st text; v_msg text;
  BEGIN
    PERFORM set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN '' ELSE json_build_object('sub', p_user, 'role', 'authenticated')::text END, true);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user::text, ''), true);
    BEGIN
      EXECUTE 'SET LOCAL ROLE ' || CASE WHEN p_user IS NULL THEN 'anon' ELSE 'authenticated' END;
      EXECUTE p_sql INTO v_res;
      v_res := 'ok:' || COALESCE(v_res, 'null');
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      v_res := 'E' || v_st || ':' || v_msg;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_res;
  END $f$;
  CREATE FUNCTION pg_temp.t_send(p_user uuid, p_shop uuid, p_id uuid, p_kind text, p_note text, p_info text, p_emp uuid, p_at text) RETURNS text LANGUAGE sql AS $f$
    SELECT pg_temp.t_run(p_user, format('SELECT public.pos_report_submit(%L, %L, %L, false, %L, %L, %L, %L)', p_shop, p_id, p_kind, p_note, p_info, p_emp, p_at))
  $f$;
  CREATE TEMP TABLE t_sent (msg text) ON COMMIT DROP;
  CREATE OR REPLACE FUNCTION public.notify_telegram(p_message text, p_type text DEFAULT 'general')
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN INSERT INTO pg_temp.t_sent VALUES (p_message); END $f$;

  v_body := $body$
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
$body$;
  IF md5(substr(v_body, 2)) IS DISTINCT FROM '2a218fb5d3282fd974f1984d503d9568' THEN
    RAISE EXCEPTION '095 TEST: the embedded 095 is not the reviewed file (md5 %), nothing run', md5(substr(v_body, 2));
  END IF;
  EXECUTE v_body;

  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
  SELECT '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', u || '@local.test', now(), now(), now() FROM unnest(ARRAY[c_cash, c_view, c_out]) u;
  INSERT INTO public.shop_users (shop_id, user_id, email, role, active) VALUES (c_real, c_cash, c_cash || '@local.test', 'cashier', true), (c_real, c_view, c_view || '@local.test', 'viewer', true);
  INSERT INTO public.shops (slug, name, owner_email) VALUES ('t095-other', 'T095', c_out || '@local.test') RETURNING id INTO c_shop2;
  INSERT INTO public.employees (shop_id, name, pin_hash, role) VALUES (c_real, 'T095 A', 't095-a', 'cashier') RETURNING id INTO c_emp;
  INSERT INTO public.employees (shop_id, name, pin_hash, role) VALUES (c_shop2, 'T095 B', 't095-b', 'cashier') RETURNING id INTO c_emp2;

  -- T1 who may send
  v_bad := '';
  FOR r IN SELECT * FROM (VALUES (NULL::uuid, c_real, 'visitor'), (c_out, c_real, 'stranger'), (c_view, c_real, 'viewer'), (c_cash, c_shop2, 'cashier of another shop')) x(u, shop, who) LOOP
    v := pg_temp.t_send(r.u, r.shop, gen_random_uuid(), 'print', '', '{}', NULL, NULL);
    IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' ' || r.who || ' ' || v; END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM public.pos_reports;
  report := report || CASE WHEN v_bad = '' AND v_n = 0 THEN E'\nPASS' ELSE E'\nFAIL' END || ' T1 visitors, strangers, viewers and other shops are refused' || v_bad;

  -- T2 numbers, and the same report twice
  v := pg_temp.t_send(c_cash, c_real, c_r1, 'print', '  paper out  ', '{"lastQueue": 7}', c_emp, '2099-01-01');
  v2 := pg_temp.t_send(c_cash, c_real, c_r1, 'print', 'paper out', '{}', c_emp, NULL);
  v_bad := pg_temp.t_send(c_cash, c_real, c_r2, 'pay', '', '[1]', c_emp2, '2026-01-01');
  SELECT count(*) INTO v_n FROM public.pos_reports;
  report := report || CASE WHEN v = 'ok:1' AND v2 = 'ok:1' AND v_bad = 'ok:2' AND v_n = 2 THEN E'\nPASS' ELSE E'\nFAIL' END || ' T2 numbers 1 and 2; a repeat gets its old number and is saved once: ' || v || ' ' || v2 || ' ' || v_bad;

  -- T3 what is stored
  SELECT string_agg(concat_ws('/', number, note, info::text, employee_id = c_emp, can_sell, status, reported_at <= now(), reported_at = '2026-01-01'), ' ; ' ORDER BY number) INTO v FROM public.pos_reports;
  report := report || CASE WHEN v = '1/paper out/{"lastQueue": 7}/t/f/new/t/f ; 2/{}/f/new/t/t' THEN E'\nPASS' ELSE E'\nFAIL' END || ' T3 note trimmed, wrong info dropped, staff of another shop dropped, a clock ahead is corrected: ' || v;

  -- T4 unknown kind and a missing answer are refused, a long note is cut
  v := pg_temp.t_send(c_cash, c_real, gen_random_uuid(), 'x', '', '{}', NULL, NULL);
  v2 := pg_temp.t_send(c_cash, c_real, gen_random_uuid(), 'other', repeat('ก', 1500), '{}', NULL, NULL);
  SELECT max(char_length(note)) INTO v_n FROM public.pos_reports;
  report := report || CASE WHEN v LIKE 'E23514%' AND v2 = 'ok:3' AND v_n = 1000 THEN E'\nPASS' ELSE E'\nFAIL' END || ' T4 unknown kind refused, long note cut to 1000: ' || left(v, 40) || ' ' || v2;

  -- T5 nobody reads or changes the table directly; the website's server may read and close, not delete
  v_bad := '';
  FOR r IN SELECT * FROM (VALUES (NULL::uuid), (c_cash), (c_out)) x(u) LOOP
    v := pg_temp.t_run(r.u, 'SELECT count(*) FROM public.pos_reports'); IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' read ' || v; END IF;
    v := pg_temp.t_run(r.u, 'UPDATE public.pos_reports SET status = ''done'' RETURNING 1'); IF v NOT LIKE 'E42501%' THEN v_bad := v_bad || ' change ' || v; END IF;
  END LOOP;
  IF NOT has_table_privilege('service_role', 'public.pos_reports', 'SELECT') OR NOT has_table_privilege('service_role', 'public.pos_reports', 'UPDATE') THEN v_bad := v_bad || ' server cannot read or close'; END IF;
  IF has_table_privilege('service_role', 'public.pos_reports', 'DELETE') OR has_table_privilege('service_role', 'public.pos_reports', 'INSERT') THEN v_bad := v_bad || ' server can add or delete'; END IF;
  report := report || CASE WHEN v_bad = '' THEN E'\nPASS' ELSE E'\nFAIL' END || ' T5 the table is closed to every sign-in' || v_bad;

  -- T6 Telegram: one message per saved report, no note in it
  SELECT count(*), string_agg(msg, ' | ') INTO v_n, v FROM pg_temp.t_sent;
  report := report || CASE WHEN v_n = 3 AND v NOT LIKE '%paper%' AND v LIKE '%ขายต่อไม่ได้!%เรื่องที่ 1: พิมพ์ไม่ออก%' THEN E'\nPASS' ELSE E'\nFAIL' END || ' T6 one Telegram message per report, without the note: ' || v_n;

  -- T7 no more than 30 an hour; the device keeps the rest
  FOR v_n IN 4..30 LOOP v := pg_temp.t_send(c_cash, c_real, gen_random_uuid(), 'slow', '', '{}', NULL, NULL); END LOOP;
  v2 := pg_temp.t_send(c_cash, c_real, gen_random_uuid(), 'slow', '', '{}', NULL, NULL);
  report := report || CASE WHEN v = 'ok:30' AND v2 LIKE '%TOO_MANY_REPORTS' AND pg_temp.t_send(c_cash, c_real, c_r1, 'print', '', '{}', NULL, NULL) = 'ok:1' THEN E'\nPASS' ELSE E'\nFAIL' END || ' T7 the 31st in an hour is refused, a repeat still gets its number: ' || v || ' ' || v2;

  RAISE EXCEPTION E'095 TEST RESULTS (nothing was changed)%', report;
END
$test$;
