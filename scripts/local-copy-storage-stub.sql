-- Run on a LOCAL restore copy only (Docker pgf), never on Supabase.
-- The pg_dump restore has no storage schema, so storage policies cannot be tested locally.
-- This gives the copy storage.buckets / storage.objects with the live columns, RLS on, the
-- grants Supabase gives anon / authenticated, the 5 live buckets (no files) and the 18 live
-- policies on storage.objects (checked 2026-12-02: fingerprint 92aedc05ea957af7caa0186577517074).
-- Live trigger protect_objects_delete is copied (reported by the 082 review: BEFORE DELETE FOR EACH STATEMENT,
-- 42501 'Direct deletion from storage tables is not allowed...' even when 0 rows match). Its function body
-- here is Supabase storage's protect_delete() as published (lets a delete through only when the setting
-- storage.allow_delete_query is 'true'); not compared with live, which could not be reached 2026-12-02.
-- update_updated_at is not copied.
-- docker exec -i pgf psql -U postgres -d <copy> -v ON_ERROR_STOP=1 < scripts/local-copy-storage-stub.sql
BEGIN;
CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
DROP TABLE IF EXISTS storage.objects;
DROP TABLE IF EXISTS storage.buckets;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  owner uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  public boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
CREATE TABLE storage.objects (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  bucket_id text REFERENCES storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  last_accessed_at timestamptz DEFAULT now(),
  metadata jsonb,
  path_tokens text[],
  version text,
  owner_id text,
  user_metadata jsonb,
  archived_at timestamptz,
  is_delete_marker boolean NOT NULL DEFAULT false,
  is_versioned boolean NOT NULL DEFAULT false,
  UNIQUE (bucket_id, name)
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
INSERT INTO storage.buckets (id, name, public) VALUES
  ('destination-images', 'destination-images', true),
  ('guide-photos', 'guide-photos', true),
  ('site-assets', 'site-assets', true),
  ('staff-photos', 'staff-photos', true),
  ('purchase-receipts', 'purchase-receipts', true);

CREATE POLICY "Public Access flrqo9_0" ON storage.objects FOR DELETE TO anon USING (true);
CREATE POLICY "Public Access flrqo9_1" ON storage.objects FOR SELECT TO anon USING (true);
CREATE POLICY "Public Access flrqo9_2" ON storage.objects FOR UPDATE TO anon USING (true);
CREATE POLICY "Public Access flrqo9_3" ON storage.objects FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Public Access lsg847_0" ON storage.objects FOR SELECT TO anon USING (true);
CREATE POLICY "Public Access lsg847_1" ON storage.objects FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Public Access lsg847_2" ON storage.objects FOR UPDATE TO anon USING (true);
CREATE POLICY "Public Access lsg847_3" ON storage.objects FOR DELETE TO anon USING (true);
CREATE POLICY "Public Access lz79te_0" ON storage.objects FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Public Access lz79te_1" ON storage.objects FOR UPDATE TO anon USING (true);
CREATE POLICY "Public Access lz79te_2" ON storage.objects FOR SELECT TO anon USING (true);
CREATE POLICY "Public Access lz79te_3" ON storage.objects FOR DELETE TO anon USING (true);
CREATE POLICY "anon can read purchase receipts" ON storage.objects FOR SELECT TO anon USING (bucket_id = 'purchase-receipts');
CREATE POLICY "anon can update purchase receipts" ON storage.objects FOR UPDATE TO anon USING (bucket_id = 'purchase-receipts');
CREATE POLICY "anon can upload purchase receipts" ON storage.objects FOR INSERT TO anon WITH CHECK (bucket_id = 'purchase-receipts');
CREATE POLICY "anon: read staff photos" ON storage.objects FOR SELECT TO anon USING (bucket_id = 'staff-photos');
CREATE POLICY "anon: update staff photos" ON storage.objects FOR UPDATE TO anon USING (bucket_id = 'staff-photos');
CREATE POLICY "anon: upload staff photos" ON storage.objects FOR INSERT TO anon WITH CHECK (bucket_id = 'staff-photos');
CREATE OR REPLACE FUNCTION storage.protect_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') <> 'true' THEN
    RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'
      USING HINT = 'This prevents accidental data loss from orphaned objects.',
            ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS protect_objects_delete ON storage.objects;
CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
COMMIT;
