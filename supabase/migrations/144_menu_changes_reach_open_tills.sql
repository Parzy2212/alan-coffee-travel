-- 144: a price or menu change reaches the tills that are already open.
-- The till has listened to recipes and menu_variants since long ago, but the database never sent them. Who may read them does not change.
-- Undo: rollback-144.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')) THEN
    RAISE EXCEPTION '144: the realtime publication is missing, nothing changed';
  END IF;
  IF NOT ((SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename IN ('recipes', 'menu_variants')) = 0) THEN
    RAISE EXCEPTION '144: the menu tables are already sent, nothing changed';
  END IF;
END
$gate$;

ALTER PUBLICATION supabase_realtime ADD TABLE public.recipes, public.menu_variants;

COMMIT;
