-- 147: two people of one shop can no longer get the same PIN. One function adds an employee with a PIN or changes a PIN.
-- The pages move to it in a later release; until then they save as before. Undo: rollback-147.sql. Runs once: the gate stops a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $gate$
BEGIN
  IF NOT (to_regprocedure('public.employee_set_pin(uuid, uuid, text, text, text, text)') IS NULL) THEN
    RAISE EXCEPTION '147: employee_set_pin(uuid, uuid, text, text, text, text) is already there, nothing changed';
  END IF;
END
$gate$;

CREATE FUNCTION public.employee_set_pin(p_shop_id uuid, p_employee_id uuid, p_pin text, p_name text DEFAULT NULL, p_role text DEFAULT NULL, p_notes text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_owner boolean;
  v_scope text := 'pinset:' || p_shop_id::text;
  v_role  text;
  v_wait  int;
  v_id    uuid := p_employee_id;
BEGIN
  PERFORM public.require_shop_staff(p_shop_id, ARRAY['owner', 'manager']);
  v_owner := EXISTS (SELECT 1 FROM public.user_shop_ids_by_role(ARRAY['owner']) s WHERE s = p_shop_id);
  IF COALESCE(p_pin, '') !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'a PIN is 4 digits' USING ERRCODE = '22023';
  END IF;

  IF p_employee_id IS NULL THEN
    v_role := COALESCE(p_role, 'cashier');
    IF NULLIF(btrim(COALESCE(p_name, '')), '') IS NULL THEN
      RAISE EXCEPTION 'a new employee needs a name' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_name IS NOT NULL OR p_role IS NOT NULL OR p_notes IS NOT NULL THEN
      RAISE EXCEPTION 'for an existing employee only the PIN is changed here' USING ERRCODE = '22023';
    END IF;
    SELECT role INTO v_role FROM public.employees WHERE id = p_employee_id AND shop_id = p_shop_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'employee not found in this shop' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF NOT v_owner AND v_role <> 'cashier' THEN
    RAISE EXCEPTION 'only the owner can set the PIN of a manager' USING ERRCODE = '42501';
  END IF;

  -- two people saving the same PIN at the same moment: the second waits and is refused
  PERFORM pg_advisory_xact_lock(82, hashtext('pins:' || p_shop_id::text));
  IF NOT v_owner THEN
    v_wait := public.pin_attempt_wait(v_scope);
    IF v_wait > 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'locked', 'wait', v_wait);
    END IF;
    -- every try counts, also one that is saved: trying PINs on one cashier until one is "taken" would find the PIN of
    -- somebody else. From the tenth on each one is followed by a wait, until a day passes without any; the owner is not limited.
    PERFORM public.pin_attempt_record(v_scope, false, 10, 60, 1800);
  END IF;

  BEGIN
    -- hashes are salted, so the unique index never sees two equal PINs. People who left count too: they can be switched on
    -- again. A stored value that is not a usual hash cannot be anybody's PIN; crypt() would fail on it.
    IF EXISTS (SELECT 1 FROM public.employees e
               WHERE e.shop_id = p_shop_id AND e.id IS DISTINCT FROM p_employee_id
                 AND CASE WHEN e.pin_hash ~ '^[$]2[abxy][$](0[4-9]|1[0-2])[$][./A-Za-z0-9]{53}$'
                          THEN e.pin_hash = crypt(p_pin, e.pin_hash) ELSE false END) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'pin_taken');
    END IF;

    IF p_employee_id IS NULL THEN
      INSERT INTO public.employees (shop_id, name, role, notes, pin_hash)
      VALUES (p_shop_id, btrim(p_name), v_role, NULLIF(btrim(COALESCE(p_notes, '')), ''), crypt(p_pin, gen_salt('bf', 10)))
      RETURNING id INTO v_id;
    ELSE
      UPDATE public.employees SET pin_hash = crypt(p_pin, gen_salt('bf', 10)) WHERE id = p_employee_id;
    END IF;
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    -- given back as an answer: raised, it would also undo the count above
    RETURN jsonb_build_object('ok', false, 'error', 'failed', 'detail', SQLERRM);
  END;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END
$function$;
REVOKE ALL ON FUNCTION public.employee_set_pin(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_set_pin(uuid, uuid, text, text, text, text) TO authenticated;

COMMIT;
