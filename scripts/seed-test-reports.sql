-- Bills for scripts/test-reports.mjs. LOCAL COPY ONLY: it takes every existing bill of the copy out of the reports.
DO $$ BEGIN IF current_database() NOT IN ('m086', 'sprint') THEN RAISE EXCEPTION 'local copy only'; END IF; END $$;
BEGIN;
SET LOCAL session_replication_role = replica;
UPDATE orders SET status = 'test', is_test = true WHERE status = 'paid';
DELETE FROM order_items WHERE order_id::text LIKE 'e1000000%'; DELETE FROM orders WHERE id::text LIKE 'e1000000%'; DELETE FROM recipes WHERE id::text LIKE 'e1000000%';
INSERT INTO recipes (id, product_name, price_lak, is_active, shop_id) VALUES
  ('e1000000-0000-0000-0000-0000000000a1', 'Report A', 25000, true, '9afdd9eb-728d-4e36-8077-492c92dbef30'), ('e1000000-0000-0000-0000-0000000000a2', 'Report B', 20000, true, '9afdd9eb-728d-4e36-8077-492c92dbef30');
CREATE TEMP TABLE t AS SELECT (now() AT TIME ZONE 'Asia/Vientiane')::date AS d, (SELECT staff_id FROM orders LIMIT 1) AS st;
INSERT INTO orders (id, staff_id, shop_id, status, is_test, subtotal_lak, discount_amount, discount_lak, total_lak, payment_method, queue_number, created_at)
SELECT ('e1000000-0000-0000-0000-00000000000' || n)::uuid, st, '9afdd9eb-728d-4e36-8077-492c92dbef30', stat, stat = 'test', sub, disc, disc, sub - disc, 'cash', 900 + n, (d - back + tm) AT TIME ZONE 'Asia/Vientiane'
FROM t, (VALUES (1, 'paid', 70000, 7000, 0, time '09:00'), (2, 'paid', 35000, 0, 0, time '10:00'), (3, 'paid', 50000, 0, 1, time '09:00'),
                (4, 'paid', 25000, 0, 5, time '12:00'), (5, 'paid', 30000, 0, 6, time '00:01'), (8, 'paid', 17000, 0, 7, time '23:59'), (6, 'test', 90000, 0, 0, time '09:00'), (7, 'void', 90000, 0, 0, time '09:00')) v(n, stat, sub, disc, back, tm);
INSERT INTO order_items (order_id, recipe_id, qty, unit_price_lak, unit_cost_lak, customization)
SELECT ('e1000000-0000-0000-0000-00000000000' || n)::uuid, CASE r WHEN 'A' THEN 'e1000000-0000-0000-0000-0000000000a1'::uuid WHEN 'B' THEN 'e1000000-0000-0000-0000-0000000000a2'::uuid END, q, p, c, x
FROM (VALUES (1, 'A', 2, 25000, 8000, 'เย็น หวานน้อย'), (1, 'B', 1, 20000, NULL, 'ร้อน ไม่หวาน'), (2, '-', 1, 35000, 10000, NULL), (3, 'A', 2, 25000, 8000, NULL),
             (4, 'A', 1, 25000, 8000, NULL), (5, 'A', 1, 30000, 8000, NULL), (8, 'A', 1, 17000, 8000, NULL), (6, 'A', 1, 90000, 8000, NULL), (7, 'A', 1, 90000, 8000, NULL)) v(n, r, q, p, c, x);
COMMIT;
-- the finance tab shows its first-time setup until there is a starting amount
INSERT INTO initial_capital (amount_lak, as_of_date) SELECT 1000000, '2026-01-01' WHERE NOT EXISTS (SELECT 1 FROM initial_capital);
