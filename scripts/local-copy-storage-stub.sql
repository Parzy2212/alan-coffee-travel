-- Run on a LOCAL restore copy only (Docker pgf), never on Supabase.
-- The pg_dump restore has no storage schema, so storage policies cannot be tested locally.
-- This gives the copy storage.buckets / storage.objects as on live, copied from the backup dump
-- D:/alan-backups/alan-db_2026-11-13_094513_logins-and-file-list.dump (pg_restore -s -n storage):
-- objects: every column (path_tokens generated), primary key, bucket foreign key, all 9 other indexes (no plain
-- UNIQUE (bucket_id, name): only partial / versioned unique indexes, so ON CONFLICT (bucket_id, name) fails
-- with 42P10 as on live), triggers protect_objects_delete + update_objects_updated_at with their function
-- bodies, RLS on, the live grants, and the 18 live policies (checked 2026-12-02: fingerprint
-- 92aedc05ea957af7caa0186577517074). buckets: columns, primary key, unique name, the 5 live buckets (no
-- files); its lifecycle / versioning triggers are not copied (nothing here writes buckets).
-- docker exec -i pgf psql -U postgres -d <copy> -v ON_ERROR_STOP=1 < scripts/local-copy-storage-stub.sql
BEGIN;
CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
DROP TABLE IF EXISTS storage.objects;
DROP TABLE IF EXISTS storage.buckets;
DROP TYPE IF EXISTS storage.buckettype;
CREATE TYPE storage.buckettype AS ENUM ('STANDARD', 'ANALYTICS', 'VECTOR');
CREATE TABLE storage.buckets (
  id text NOT NULL PRIMARY KEY,
  name text NOT NULL,
  owner uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  public boolean DEFAULT false,
  avif_autodetection boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text,
  type storage.buckettype DEFAULT 'STANDARD' NOT NULL,
  versioning_status text DEFAULT 'DISABLED' NOT NULL,
  lifecycle_configuration jsonb,
  lifecycle_configuration_generation uuid
);
CREATE UNIQUE INDEX bname ON storage.buckets USING btree (name);
CREATE TABLE storage.objects (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  bucket_id text,
  name text,
  owner uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  last_accessed_at timestamptz DEFAULT now(),
  metadata jsonb,
  path_tokens text[] GENERATED ALWAYS AS (string_to_array(name, '/'::text)) STORED,
  version text,
  owner_id text,
  user_metadata jsonb,
  archived_at timestamptz,
  is_delete_marker boolean DEFAULT false NOT NULL,
  is_versioned boolean DEFAULT false NOT NULL
);
ALTER TABLE ONLY storage.objects ADD CONSTRAINT objects_pkey PRIMARY KEY (id);
ALTER TABLE ONLY storage.objects ADD CONSTRAINT "objects_bucketId_fkey" FOREIGN KEY (bucket_id) REFERENCES storage.buckets(id);
CREATE INDEX idx_objects_bucket_id_name ON storage.objects USING btree (bucket_id, name COLLATE "C");
CREATE INDEX idx_objects_bucket_id_name_lower ON storage.objects USING btree (bucket_id, lower(name) COLLATE "C");
CREATE UNIQUE INDEX idx_objects_current_version ON storage.objects USING btree (bucket_id, name COLLATE "C") WHERE (archived_at IS NULL);
CREATE INDEX idx_objects_delete_markers ON storage.objects USING btree (bucket_id, name COLLATE "C") WHERE is_delete_marker;
CREATE UNIQUE INDEX idx_objects_null_version ON storage.objects USING btree (bucket_id, name COLLATE "C") WHERE (NOT is_versioned);
CREATE INDEX name_prefix_search ON storage.objects USING btree (name text_pattern_ops);
CREATE INDEX objects_archived_due_idx ON storage.objects USING btree (bucket_id, archived_at, name COLLATE "C") INCLUDE (id, version, is_delete_marker) WHERE (archived_at IS NOT NULL);
CREATE UNIQUE INDEX objects_archived_order_uq ON storage.objects USING btree (bucket_id, name COLLATE "C", archived_at) WHERE (archived_at IS NOT NULL);
CREATE UNIQUE INDEX objects_bucket_id_name_version_key ON storage.objects USING btree (bucket_id, name COLLATE "C", version) NULLS NOT DISTINCT;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects, storage.buckets TO service_role;
GRANT SELECT, INSERT, DELETE, UPDATE ON storage.objects, storage.buckets TO anon, authenticated;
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
    -- Check if storage.allow_delete_query is set to 'true'
    IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') != 'true' THEN
        RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'
            USING HINT = 'This prevents accidental data loss from orphaned objects.',
                  ERRCODE = '42501';
    END IF;
    RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION storage.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW; 
END;
$$;
CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
CREATE TRIGGER update_objects_updated_at BEFORE UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION storage.update_updated_at_column();
COMMIT;
