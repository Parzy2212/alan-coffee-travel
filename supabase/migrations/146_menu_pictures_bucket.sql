-- 146: a place for menu pictures; there was none. The page can use it after its own change (it still asks to overwrite,
-- which is not allowed here).
-- Everybody may see the pictures (the till shows them by address); only the owner may add one, in recipes/, JPEG or PNG up to 2 MB.
-- Undo: rollback-146.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'storage.objects'::regclass AND polname = 'menu_images_owner_insert')) THEN
    RAISE EXCEPTION '146: the upload rule is already there, nothing changed';
  END IF;
  IF NOT (NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'menu-images') OR EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'menu-images' AND public AND file_size_limit = 2097152 AND allowed_mime_types = ARRAY['image/jpeg', 'image/png'])) THEN
    RAISE EXCEPTION '146: a menu-images bucket with other settings is there, nothing changed';
  END IF;
END
$gate$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('menu-images', 'menu-images', true, 2097152, ARRAY['image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY menu_images_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-images' AND name LIKE 'recipes/%' AND public.real_shop_role_in(ARRAY['owner']));

COMMIT;
