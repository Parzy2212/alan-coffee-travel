-- ============================================================
--  Migration 088: the public key can no longer read the shop's costs, menu table and owner contacts,
--  nor upload or overwrite files (pre-opening list item 5, second half).
--  ONLY after 087 is live AND the site version that signs these reads in is deployed and open devices
--  have reloaded: an older /pos page would stop loading its menu.
--  Run docs/check-088-live-before.sql and docs/test-088-public_key_step2.sql first.
-- ============================================================
DO $gate$
BEGIN
  IF to_regprocedure('public.pin_guess_record(uuid,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION '088: run 087 first, nothing changed';
  END IF;
END
$gate$;

DROP POLICY IF EXISTS "Public read inventory" ON public.inventory;
DROP POLICY IF EXISTS "anon: read inventory" ON public.inventory;
DROP POLICY IF EXISTS "Public read recipes" ON public.recipes;
DROP POLICY IF EXISTS "anon: read recipes" ON public.recipes;
DROP POLICY IF EXISTS menu_variants_read ON public.menu_variants;
DROP POLICY IF EXISTS loyalty_settings_read ON public.loyalty_settings;
DROP POLICY IF EXISTS shops_public_read ON public.shops;
DROP POLICY IF EXISTS f_inventory_read ON public.inventory;
DROP POLICY IF EXISTS f_recipes_read ON public.recipes;
DROP POLICY IF EXISTS f_menu_variants_read ON public.menu_variants;
DROP POLICY IF EXISTS f_loyalty_settings_read ON public.loyalty_settings;
DROP POLICY IF EXISTS f_shops_read ON public.shops;

CREATE POLICY f_inventory_read ON public.inventory FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_recipes_read ON public.recipes FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_menu_variants_read ON public.menu_variants FOR SELECT TO authenticated USING (public.real_shop_role_in(ARRAY['owner', 'manager', 'cashier', 'viewer']));
CREATE POLICY f_loyalty_settings_read ON public.loyalty_settings FOR SELECT TO authenticated
  USING (shop_id IN (SELECT public.user_shop_ids_by_role(ARRAY['owner', 'manager', 'cashier', 'viewer'])));
-- own shops only (anyone can sign up, and the row holds the owner's email). The second half lets the
-- sign-up wizard read its new shop back before the membership row exists.
CREATE POLICY f_shops_read ON public.shops FOR SELECT TO authenticated
  USING (id IN (SELECT public.user_shop_ids()) OR owner_email = (auth.jwt() ->> 'email'));
REVOKE SELECT ON public.inventory, public.recipes, public.menu_variants, public.loyalty_settings, public.shops FROM anon;

DO $files$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'Public Access %'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END
$files$;
