-- Migration 121: update_category wrote categories.updated_at, a column that does not exist, so every edit of a menu category failed.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF (SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = 'public.update_category(uuid,text,text,text,text,text,integer,boolean)'::regprocedure) <> '98fddbad3eab75a525ce1c388dfe4ab8' THEN
    RAISE EXCEPTION '121: update_category is not the version this was written for, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.update_category(p_id uuid, p_name text DEFAULT NULL::text, p_name_th text DEFAULT NULL::text, p_name_lo text DEFAULT NULL::text, p_icon text DEFAULT NULL::text, p_color text DEFAULT NULL::text, p_sort_order integer DEFAULT NULL::integer, p_is_active boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_real_shop_role('{owner}'::text[]);
  UPDATE categories SET
    name       = COALESCE(NULLIF(p_name, ''),    name),
    name_th    = CASE WHEN p_name_th  IS NULL THEN name_th    ELSE NULLIF(p_name_th,  '') END,
    name_lo    = CASE WHEN p_name_lo  IS NULL THEN name_lo    ELSE NULLIF(p_name_lo,  '') END,
    icon       = CASE WHEN p_icon     IS NULL THEN icon       ELSE NULLIF(p_icon,     '') END,
    color      = CASE WHEN p_color    IS NULL THEN color      ELSE NULLIF(p_color,    '') END,
    sort_order = COALESCE(p_sort_order, sort_order),
    is_active  = COALESCE(p_is_active,  is_active)
  WHERE id = p_id;
END;
$function$;

COMMIT;
