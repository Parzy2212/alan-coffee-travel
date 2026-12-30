// A made-up shop for the browser tests of the back office: what every database call answers, and the address of each page.
export const SHOP = '00000000-0000-4000-8000-0000000000a1', id = n => `00000000-0000-4000-8000-0000000000${n}`
export const ago = h => new Date(Date.now() - h * 36e5).toISOString()
export const STAFF = [['e1', 'Test Person A'], ['e2', 'Test Person B'], ['e3', 'Test Person C']].map(([n, name]) => ({ id: id(n), name, name_th: null, name_lo: null, role: 'cashier', is_active: true, notes: null, shop_id: SHOP }))
export const sum = { net: 1234000, gross: 1250000, discount: 16000, bills: 12, items: 30, profit: 800000, items_without_cost: 1, net_with_cost: 1200000 }
// the colour is the shop's own choice, not the gold the pages had
export const cat = (n, name, extra = {}) => ({ id: id(n), name, name_th: 'หมวดชื่อยาวพอสมควร', name_lo: 'ໝວດ', icon: null, color: '#c98a4c', parent_id: null, sort_order: 1, is_active: true, menu_count: 0, children: [], ...extra })
export const ANSWERS = {
  shop_users: [{ shop_id: SHOP, role: 'owner', active: true, email: 'x@local.test', user_id: id('b1') }], shops: { id: SHOP, name: 'Test Shop' },
  employees: STAFF, employee_shifts: [{ id: 's1', employee_id: id('e1'), clocked_in: ago(3), clocked_out: null }, { id: 's2', employee_id: id('e2'), clocked_in: ago(900), clocked_out: null }],
  'rpc/get_all_staff': STAFF, 
  // e1 clocked in, e2 has no line for today (the database calls that 'absent'), e3 is on leave
  'rpc/get_staff_today_status': [{ ...STAFF[0], clock_in: ago(3), clock_out: null, today_status: 'present', late_minutes: 0 }, { ...STAFF[1], clock_in: null, clock_out: null, today_status: 'absent', late_minutes: 0 }, { ...STAFF[2], clock_in: null, clock_out: null, today_status: 'leave', late_minutes: 0 }],
  'rpc/get_staff_analytics': STAFF.map((s, i) => ({ staff_id: s.id, name: s.name, days_present: i ? 0 : 5, punctuality_pct: i ? 100 : 80, total_orders: 0, total_sales: 0, total_hours: 0, orders_per_hour: 0, avg_late_min: 0 })),
  'rpc/get_today_orders': [{ id: 'o1', queue_number: 7, status: 'paid', total_lak: 50000, customer_name: null, created_at_vt: ago(0.1), items: [{ name: 'Test Latte', qty: 2 }] }],
  'rpc/get_hourly_sales': [{ hour: 9, sales: 1234000, order_count: 12 }],
  'rpc/get_customization_stats': [{ category: 'sweetness', label: 'หวานน้อย', cnt: 4 }, { category: 'temperature', label: 'เย็น', cnt: 4 }],
  'rpc/get_queue_performance': { peak_hour: 9, orders_per_hour: 1.5 },
  'rpc/get_stock_value': { total_value: 12345000, low_count: 1, top_used: [{ name: 'Test Coffee Beans', used_qty: 1200, unit: 'g' }] },
  'rpc/get_stock_detail': [{ id: id('f1'), name: 'Test Coffee Beans House', name_th: 'เมล็ดกาแฟคั่วกลาง', name_lo: null, unit: 'g', current_qty: 137981, reorder_point: 1000, max_quantity: null, cost_per_unit: 250, stock_value: 34495250, days_until_empty: 40, expiry_days_remaining: null, supplier: null, storage_location: 'dry', is_active: true }],
  'rpc/get_categories_tree': [cat('c1', 'Coffee', { children: [cat('c2', 'Bakery', { parent_id: id('c1') })] })],
}
// a shop that has just opened: these three always answer one object, the rest an empty list
export const NOTHING = {
  'rpc/sales_summary': { net: 0, gross: 0, discount: 0, bills: 0, items: 0, cost: null, profit: null, items_without_cost: 0, net_with_cost: 0, days: [], menus: [] },
  'rpc/get_queue_performance': { peak_hour: null, orders_per_hour: 0 },
  'rpc/get_stock_value': { total_value: 0, low_count: 0, top_used: [] },
}
export const day = d => ({ day: d, ...sum })
export const intercept = (u, q) => {
  if (!u.pathname.startsWith('/rest/v1/')) return
  const t = u.pathname.replace('/rest/v1/', '')
  if (t === 'rpc/sales_summary') { const { p_from, p_to } = q.postDataJSON(), days = []
    for (let d = Date.parse(p_from); d <= Date.parse(p_to); d += 864e5) days.push(day(new Date(d).toISOString().slice(0, 10)))
    return { status: 200, body: { ...sum, days, menus: [{ recipe_id: 'r1', product_name: 'Test Latte', qty: 30, ...sum }] } } }
  return { status: 200, body: ANSWERS[t] ?? [] }
}
export const PAGES = { dashboard: '/cafe', owner: '/owner', menu: '/cafe?tab=menu', categories: '/cafe?tab=categories', stock: '/cafe?tab=stock', settings: '/cafe?tab=settings', staff: '/cafe?tab=staff', schedule: '/cafe?tab=schedule', employees: '/shop/team/employees', team: '/shop/team', health: '/cafe/health-check', import: '/cafe/import', templates: '/cafe/templates', recipecost: '/cafe?tab=recipe-cost' }
