-- 145: a function of its own for the settings screens of the back office, for the owner and managers.
-- Nothing else changes: the pages move to it in a later release. Undo: rollback-145.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (to_regprocedure('public.get_private_site_settings()') IS NULL) THEN
    RAISE EXCEPTION '145: get_private_site_settings() is already there, nothing changed';
  END IF;
END
$gate$;

CREATE FUNCTION public.get_private_site_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- an error, not a shorter answer: the settings form would save the missing values back as defaults
  IF NOT public.real_shop_role_in(ARRAY['owner', 'manager']) THEN
    RAISE EXCEPTION 'NOT_SHOP_STAFF' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM public.site_settings
          WHERE key = ANY (public.site_settings_public_keys()));
END
$function$;
REVOKE ALL ON FUNCTION public.get_private_site_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_private_site_settings() TO authenticated;

COMMIT;
