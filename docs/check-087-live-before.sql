-- Read-only check before migration 087. Changes nothing. Every "_ok" column should be true.
SELECT
  (SELECT bool_and((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(f)) IS NOT DISTINCT FROM m)
     FROM (VALUES ('public.cash_check_pin(uuid,text,boolean)', '3af1b9211a2bfdfe48c063082277efab'),
                  ('public.pos_shift_start(uuid,text)',        '7929c8722e7bc024b28a305a19f45f9b'),
                  ('public.verify_employee_pin(uuid,text)',    '72cb4d1d3bc821fcd7ff9055e6bc0496')) v(f, m)) AS bodies_ok,
  to_regprocedure('public.pin_guess_record(uuid,boolean,boolean)') IS NULL AS not_there_yet_ok,
  (SELECT count(*) = 4 FROM pg_policies WHERE policyname IN ('anon full access', 'anon all alan_quests', 'anon all alerts', 'loyalty_tx_anon_all')) AS open_tables_found_ok,
  (SELECT count(*) = 3 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'Public Access %' AND cmd = 'DELETE') AS open_deletes_found_ok,
  (SELECT count(*) = 0 FROM pg_policies WHERE ('anon' = ANY (roles) OR 'public' = ANY (roles)) AND permissive = 'PERMISSIVE' AND cmd <> 'SELECT'
     AND policyname NOT IN ('anon full access', 'anon all alan_quests', 'anon all alerts', 'loyalty_tx_anon_all', 'public insert reviews', 'public insert inquiries', 'clock_proofs_insert')
     AND policyname NOT LIKE 'Public Access %' AND policyname NOT LIKE 'anon can % purchase receipts') AS no_unknown_public_write_ok;
