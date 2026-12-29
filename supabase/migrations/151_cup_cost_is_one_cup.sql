-- 151: the cost of a menu item is the cost of one cup, also after the price of an ingredient changes.
-- Before, saving a recipe wrote one cup, but a new ingredient price wrote hot and iced added together. One function now does both.
-- The stored cost of every item with a recipe is worked out again once. Undo: rollback-151.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (to_regprocedure('public.set_recipe_cup_cost(uuid)') IS NULL) THEN
    RAISE EXCEPTION '151: set_recipe_cup_cost(uuid) is already there, nothing changed';
  END IF;
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.save_recipe_lines(uuid, jsonb)')) IS NOT DISTINCT FROM '44bad9b74e184cec9718ebeb6543c89f') THEN
    RAISE EXCEPTION '151: save_recipe_lines(uuid, jsonb) is not the expected version, nothing changed';
  END IF;
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_inventory_cost_cascades_to_recipes()')) IS NOT DISTINCT FROM '4e390605d2ad21963d720488413721f0') THEN
    RAISE EXCEPTION '151: fn_inventory_cost_cascades_to_recipes() is not the expected version, nothing changed';
  END IF;
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.recalculate_all_recipe_costs()')) IS NOT DISTINCT FROM 'ff96cdc7140a177f093ed5b2589f897e') THEN
    RAISE EXCEPTION '151: recalculate_all_recipe_costs() is not the expected version, nothing changed';
  END IF;
END
$gate$;

CREATE FUNCTION public.set_recipe_cup_cost(p_recipe_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_cost numeric;
BEGIN
  -- first wait for anybody who is changing this recipe, then read: otherwise the cost of the old recipe is stored
  PERFORM 1 FROM public.recipes WHERE id = p_recipe_id FOR NO KEY UPDATE;
  SELECT round(public.variant_unit_cost(v.id, 'normal', 0)) INTO v_cost
  FROM public.menu_variants v
  WHERE v.recipe_id = p_recipe_id AND v.is_active
    -- variant_unit_cost is 0 for a variant without lines; that is "no recipe", not free
    AND EXISTS (SELECT 1 FROM public.recipe_ingredients ri
                WHERE ri.recipe_id = p_recipe_id AND (ri.variant_id IS NULL OR ri.variant_id = v.id))
  ORDER BY v.price_lak, v.sort_order
  LIMIT 1;
  -- the same cost is not written again: every open till reloads its menu when a menu item changes
  UPDATE public.recipes SET cost_per_cup_lak = v_cost
  WHERE id = p_recipe_id AND cost_per_cup_lak IS DISTINCT FROM v_cost;
END
$function$;
REVOKE ALL ON FUNCTION public.set_recipe_cup_cost(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_recipe_lines(p_recipe_id uuid, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_bad int;
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager']);

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'a recipe needs at least one ingredient' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.recipes WHERE id = p_recipe_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'menu item not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_bad FROM jsonb_array_elements(p_items) i
  WHERE jsonb_typeof(i) <> 'object'
     OR (NULLIF(i ->> 'inventory_id', '') IS NULL) = (NULLIF(i ->> 'base_id', '') IS NULL)
     -- CASE, not OR: SQL may evaluate a cast before the type test next to it
     OR CASE WHEN jsonb_typeof(i -> 'qty_normal') = 'number' THEN (i ->> 'qty_normal')::numeric <= 0 ELSE true END
     OR CASE COALESCE(jsonb_typeof(i -> 'qty_less'), 'null') WHEN 'null' THEN false
             WHEN 'number' THEN (i ->> 'qty_less')::numeric < 0 ELSE true END
     OR CASE COALESCE(jsonb_typeof(i -> 'qty_more'), 'null') WHEN 'null' THEN false
             WHEN 'number' THEN (i ->> 'qty_more')::numeric < 0 ELSE true END;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'each line needs one ingredient or base recipe and an amount above 0' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_bad FROM jsonb_array_elements(p_items) i
  WHERE NULLIF(i ->> 'variant_id', '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.menu_variants v
                    WHERE v.id = (i ->> 'variant_id')::uuid AND v.recipe_id = p_recipe_id);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'hot / iced choice does not belong to this menu item' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.recipe_ingredients WHERE recipe_id = p_recipe_id;

  INSERT INTO public.recipe_ingredients (recipe_id, inventory_id, base_id, variant_id, qty_normal, qty_less, qty_more, sort_order)
  SELECT p_recipe_id,
         NULLIF(i ->> 'inventory_id', '')::uuid,
         NULLIF(i ->> 'base_id', '')::uuid,
         NULLIF(i ->> 'variant_id', '')::uuid,
         (i ->> 'qty_normal')::numeric,
         (i ->> 'qty_less')::numeric,
         (i ->> 'qty_more')::numeric,
         (n - 1)::int
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(i, n);

  PERFORM public.set_recipe_cup_cost(p_recipe_id);
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_inventory_cost_cascades_to_recipes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF OLD.cost_per_unit IS DISTINCT FROM NEW.cost_per_unit THEN
    PERFORM public.set_recipe_cup_cost(x.recipe_id) FROM (
      SELECT ri.recipe_id FROM recipe_ingredients ri WHERE ri.inventory_id = NEW.id
      UNION
      SELECT ri.recipe_id FROM recipe_ingredients ri
      JOIN recipe_base_ingredients rbi ON rbi.base_id = ri.base_id
      WHERE rbi.inventory_id = NEW.id
      ORDER BY 1
    ) x;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.recalculate_all_recipe_costs()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n INTEGER;
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager']);
  PERFORM public.set_recipe_cup_cost(x.recipe_id) FROM (SELECT DISTINCT recipe_id FROM recipe_ingredients ORDER BY 1) x;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

SELECT public.set_recipe_cup_cost(x.recipe_id) FROM (SELECT DISTINCT recipe_id FROM public.recipe_ingredients ORDER BY 1) x;

COMMIT;
