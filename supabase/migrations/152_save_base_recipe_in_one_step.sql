-- 152: a base recipe (such as a milk mix) is saved in one step: all of it or nothing, and the menu items that use it get their new cost at once.
-- Before, the page sent three requests; a lost connection between them left a base without ingredients. The amount it makes is given, not guessed.
-- Needs 151. The page moves to it in a later release. Undo: rollback-152.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (to_regprocedure('public.save_base_recipe(uuid, text, text, numeric, jsonb)') IS NULL) THEN
    RAISE EXCEPTION '152: save_base_recipe(uuid, text, text, numeric, jsonb) is already there, nothing changed';
  END IF;
  IF NOT (to_regprocedure('public.set_recipe_cup_cost(uuid)') IS NOT NULL) THEN
    RAISE EXCEPTION '152: 151 is not installed yet, nothing changed';
  END IF;
END
$gate$;

CREATE FUNCTION public.save_base_recipe(p_id uuid, p_name text, p_unit text, p_yield numeric, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id   uuid := p_id;
  v_name text := NULLIF(btrim(COALESCE(p_name, '')), '');
  v_unit text := NULLIF(btrim(COALESCE(p_unit, '')), '');
  v_bad  int;
BEGIN
  PERFORM public.require_real_shop_role(ARRAY['owner', 'manager']);
  IF v_name IS NULL OR v_unit IS NULL THEN
    RAISE EXCEPTION 'a base recipe needs a name and a unit' USING ERRCODE = '22023';
  END IF;
  -- NaN and Infinity are numerics too, and both are "above 0"
  IF p_yield IS NULL OR p_yield <= 0 OR p_yield >= 1000000000 THEN
    RAISE EXCEPTION 'the amount a base recipe makes must be above 0 and below 1,000,000,000' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'a base recipe needs at least one ingredient' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_bad FROM jsonb_array_elements(p_items) i
  WHERE jsonb_typeof(i) <> 'object' OR NULLIF(i ->> 'inventory_id', '') IS NULL
     -- CASE, not OR: SQL may evaluate a cast before the type test next to it
     OR CASE WHEN jsonb_typeof(i -> 'qty') = 'number' THEN (i ->> 'qty')::numeric <= 0 ELSE true END;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'each line needs an ingredient and an amount above 0' USING ERRCODE = '22023';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.recipe_bases (name, unit, yield_qty) VALUES (v_name, v_unit, p_yield) RETURNING id INTO v_id;
  ELSE
    UPDATE public.recipe_bases SET name = v_name, unit = v_unit, yield_qty = p_yield WHERE id = p_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'base recipe not found' USING ERRCODE = 'P0002';
    END IF;
    DELETE FROM public.recipe_base_ingredients WHERE base_id = p_id;
  END IF;

  INSERT INTO public.recipe_base_ingredients (base_id, inventory_id, qty, sort_order)
  SELECT v_id, (i ->> 'inventory_id')::uuid, (i ->> 'qty')::numeric, (n - 1)::int
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(i, n);

  PERFORM public.set_recipe_cup_cost(x.recipe_id)
  FROM (SELECT DISTINCT recipe_id FROM public.recipe_ingredients WHERE base_id = v_id ORDER BY 1) x;
  RETURN v_id;
END
$function$;
REVOKE ALL ON FUNCTION public.save_base_recipe(uuid, text, text, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_base_recipe(uuid, text, text, numeric, jsonb) TO authenticated;

COMMIT;
