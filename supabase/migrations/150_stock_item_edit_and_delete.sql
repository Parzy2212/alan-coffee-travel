-- 150: editing a stock item saves every box of the form, and an item that is in use keeps its unit and cannot be deleted.
-- Before: the Thai and Lao names, the maximum and the second supplier were dropped without a word. Undo: rollback-150.sql.
-- Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.update_inventory_item(uuid, text, text, text, text, numeric, numeric, numeric, text, integer, text, text, text, text, text)')) IS NOT DISTINCT FROM '4cb67df99c8d12faba85fb357665acdb') THEN
    RAISE EXCEPTION '150: update_inventory_item(uuid, text, text, text, text, numeric, numeric, numeric, text, integer, text, text, text, text, text) is not the expected version, nothing changed';
  END IF;
  IF NOT ((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = to_regprocedure('public.delete_inventory_item(uuid)')) IS NOT DISTINCT FROM 'bf68b0da9e4eafad321267f5a36d8dce') THEN
    RAISE EXCEPTION '150: delete_inventory_item(uuid) is not the expected version, nothing changed';
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.update_inventory_item(p_id uuid, p_name text DEFAULT NULL::text, p_name_th text DEFAULT NULL::text, p_name_lo text DEFAULT NULL::text, p_unit text DEFAULT NULL::text, p_reorder_point numeric DEFAULT NULL::numeric, p_max_quantity numeric DEFAULT NULL::numeric, p_cost_per_unit numeric DEFAULT NULL::numeric, p_storage_location text DEFAULT NULL::text, p_expiry_days integer DEFAULT NULL::integer, p_supplier text DEFAULT NULL::text, p_supplier_phone text DEFAULT NULL::text, p_secondary_supplier text DEFAULT NULL::text, p_secondary_supplier_phone text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_new_unit boolean;
BEGIN
  PERFORM public.require_real_shop_role('{owner,manager}'::text[]);
  -- a stored amount says nothing about its unit: another unit would turn 500 g in a recipe into 500 kg
  -- The lock first, by itself: a delivery or a recipe being saved right now is waited for, and the checks after it see it.
  PERFORM 1 FROM inventory WHERE id = p_id FOR NO KEY UPDATE;
  v_new_unit := EXISTS (SELECT 1 FROM inventory WHERE id = p_id AND unit IS DISTINCT FROM NULLIF(p_unit, '')) AND NULLIF(p_unit, '') IS NOT NULL;
  -- Only a new unit needs the lock that also stops a recipe from taking the item: with it every edit could deadlock with a recipe.
  IF v_new_unit THEN PERFORM 1 FROM inventory WHERE id = p_id FOR UPDATE; END IF;
  IF v_new_unit AND (
       EXISTS (SELECT 1 FROM inventory WHERE id = p_id AND current_qty <> 0)
    OR EXISTS (SELECT 1 FROM stock_movements WHERE inventory_id = p_id)
    OR EXISTS (SELECT 1 FROM recipe_ingredients WHERE inventory_id = p_id)
    OR EXISTS (SELECT 1 FROM recipe_base_ingredients WHERE inventory_id = p_id)
    OR EXISTS (SELECT 1 FROM shops WHERE extra_shot_inventory_id = p_id)) THEN
    RAISE EXCEPTION 'เปลี่ยนหน่วยไม่ได้ วัตถุดิบนี้มีของในสต็อกหรือถูกใช้แล้ว ให้สร้างวัตถุดิบใหม่' USING ERRCODE = '22023';
  END IF;
  UPDATE inventory SET
    name = COALESCE(NULLIF(p_name,''), name),
    name_th = CASE WHEN p_name_th IS NULL THEN name_th ELSE NULLIF(p_name_th,'') END,
    name_lo = CASE WHEN p_name_lo IS NULL THEN name_lo ELSE NULLIF(p_name_lo,'') END,
    unit = COALESCE(NULLIF(p_unit,''), unit),
    reorder_point = CASE WHEN p_reorder_point IS NULL THEN reorder_point ELSE NULLIF(p_reorder_point, 0) END,
    max_quantity = CASE WHEN p_max_quantity IS NULL THEN max_quantity ELSE NULLIF(p_max_quantity, 0) END,
    cost_per_unit = CASE WHEN p_cost_per_unit IS NULL THEN cost_per_unit ELSE p_cost_per_unit END,
    storage_location = CASE WHEN p_storage_location IS NULL THEN storage_location ELSE NULLIF(p_storage_location,'') END,
    expiry_days = CASE WHEN p_expiry_days IS NULL THEN expiry_days ELSE p_expiry_days END,
    supplier = CASE WHEN p_supplier IS NULL THEN supplier ELSE NULLIF(p_supplier,'') END,
    supplier_phone = CASE WHEN p_supplier_phone IS NULL THEN supplier_phone ELSE NULLIF(p_supplier_phone,'') END,
    secondary_supplier = CASE WHEN p_secondary_supplier IS NULL THEN secondary_supplier ELSE NULLIF(p_secondary_supplier,'') END,
    secondary_supplier_phone = CASE WHEN p_secondary_supplier_phone IS NULL THEN secondary_supplier_phone ELSE NULLIF(p_secondary_supplier_phone,'') END,
    notes = CASE WHEN p_notes IS NULL THEN notes ELSE NULLIF(p_notes,'') END,
    updated_at = NOW()
  WHERE id = p_id;
END;$function$;

CREATE OR REPLACE FUNCTION public.delete_inventory_item(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_real_shop_role('{owner,manager}'::text[]);
  PERFORM 1 FROM inventory WHERE id = p_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM recipe_ingredients WHERE inventory_id = p_id)
    OR EXISTS (SELECT 1 FROM recipe_base_ingredients WHERE inventory_id = p_id)
    OR EXISTS (SELECT 1 FROM shops WHERE extra_shot_inventory_id = p_id) THEN
    RAISE EXCEPTION 'ลบไม่ได้ วัตถุดิบนี้ยังอยู่ในสูตรหรือตั้งเป็นช็อตเพิ่ม ให้เอาออกก่อน' USING ERRCODE = '22023';
  END IF;
  UPDATE inventory SET is_active = FALSE, updated_at = NOW() WHERE id = p_id;
END;$function$;

COMMIT;
