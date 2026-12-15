-- Read-only check before migration 084 (clock in / out with a one-time code). Changes nothing.
-- Every "_ok" column should be true.
SELECT
  (SELECT bool_and((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure(f)) IS NOT DISTINCT FROM m)
     FROM (VALUES ('public.my_staff_ids(text[])', 'a55eab6da7f5d59274215db8ae831397'),
                  ('public.staff_pin_check(uuid,text)', '27bd2cc5656416e96773c3384002826d')) v(f, m))          AS helpers_082_ok,
  to_regclass('public.clock_verifications') IS NULL                                                            AS table_not_there_yet_ok,
  NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'clock-proofs')                                         AS bucket_not_there_yet_ok,
  NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'clock_proofs%')      AS policies_not_there_yet_ok,
  EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'extensions' AND p.proname = 'digest')                                            AS pgcrypto_ok,
  (SELECT count(*) = 2 FROM public.site_settings
    WHERE key IN ('shop_lat', 'shop_lng') AND value ~ '^\s*-?\d+(\.\d+)?\s*$')                                  AS shop_location_set_ok,
  (SELECT count(*) FROM public.staff WHERE is_active)                                                          AS active_staff,
  (SELECT count(*) FROM public.staff WHERE is_active AND face_descriptor IS NOT NULL)                          AS active_staff_with_face;
