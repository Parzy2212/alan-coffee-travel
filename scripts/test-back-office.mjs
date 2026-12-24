// The back office on a phone and a computer: nothing is cut off or on top of something else, one language, and staff
// states that are true. Every answer is made up here, no database.
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 (see local-copy-browser.mjs):
//   COPY_JWT_SECRET=any-long-text node scripts/test-back-office.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const SHOP = '00000000-0000-4000-8000-0000000000a1', id = n => `00000000-0000-4000-8000-0000000000${n}`
const ago = h => new Date(Date.now() - h * 36e5).toISOString()
const STAFF = [['e1', 'Test Person A'], ['e2', 'Test Person B'], ['e3', 'Test Person C']].map(([n, name]) => ({ id: id(n), name, name_th: null, name_lo: null, role: 'cashier', is_active: true, notes: null, shop_id: SHOP }))
const sum = { net: 1234000, gross: 1250000, discount: 16000, bills: 12, items: 30, profit: 800000, items_without_cost: 1, net_with_cost: 1200000 }
const cat = (n, name, extra = {}) => ({ id: id(n), name, name_th: 'หมวดชื่อยาวพอสมควร', name_lo: 'ໝວດ', icon: null, color: '#c9a84c', parent_id: null, sort_order: 1, is_active: true, menu_count: 0, children: [], ...extra })
const ANSWERS = {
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
const day = d => ({ day: d, ...sum })
const intercept = (u, q) => {
  if (!u.pathname.startsWith('/rest/v1/')) return
  const t = u.pathname.replace('/rest/v1/', '')
  if (t === 'rpc/sales_summary') { const { p_from, p_to } = q.postDataJSON(), days = []
    for (let d = Date.parse(p_from); d <= Date.parse(p_to); d += 864e5) days.push(day(new Date(d).toISOString().slice(0, 10)))
    return { status: 200, body: { ...sum, days, menus: [{ recipe_id: 'r1', product_name: 'Test Latte', qty: 30, ...sum }] } } }
  return { status: 200, body: ANSWERS[t] ?? [] }
}
const PAGES = { dashboard: '/cafe', owner: '/owner', menu: '/cafe?tab=menu', categories: '/cafe?tab=categories', stock: '/cafe?tab=stock', settings: '/cafe?tab=settings', staff: '/cafe?tab=staff', schedule: '/cafe?tab=schedule', employees: '/shop/team/employees', team: '/shop/team', health: '/cafe/health-check', import: '/cafe/import', templates: '/cafe/templates', recipecost: '/cafe?tab=recipe-cost' }
// words the shop's own screens must not show in English (names of dishes and people are made up above)
const ENGLISH = /\b(orders?|cups|just now|min ago|yesterday|avg|ready to brew|good afternoon|wrapping up|dashboard|live feed|highlights|top seller|peak hour|this week|performance|customization|stock check|bulk import|solo mode|enable team|kiosk|no orders yet|snapshot|close)\b/i

// text that sticks out of the screen, unless it is in something meant to be swiped sideways (a table or a row of tabs)
const cutOff = () => [...document.querySelectorAll('body *')].filter(e => {
  if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) return false
  const r = e.getBoundingClientRect(), s = getComputedStyle(e)
  if (!r.width || !r.height || s.visibility === 'hidden' || (r.left >= -1 && r.right <= innerWidth + 1)) return false
  if (e.closest('[data-swipe]')) return false
  return !e.closest('table, .cafe-sidebar, .shop-sidebar, .ticker, style')
}).map(e => e.textContent.trim().slice(0, 30)).slice(0, 6)

const browser = await launch()
async function visit(name, width) {
  const label = `${name} ${width}`, x = await openContext(browser, { size: { width, height: 844 }, signedIn: { id: id('b1'), email: 'x@local.test' }, intercept }), { page } = x
  try {
    await page.goto(APP + PAGES[name]); await page.waitForTimeout(3000)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true })
    const t = (await page.locator('body').innerText()).replace(/\s+/g, ' '), word = t.match(ENGLISH)
    check(`${label}: nothing cut off`, !(await page.evaluate(cutOff)).length, JSON.stringify(await page.evaluate(cutOff)))
    check(`${label}: Thai only`, !word, word && t.slice(Math.max(0, word.index - 30), word.index + 40))
    // a preview frame is sandboxed, where the harness itself cannot reach sessionStorage
    const errors = x.errors.filter(e => !e.includes('sandboxed') && !e.includes("'sessionStorage' property"))
    check(`${label}: no page error`, !errors.length, errors.join().slice(0, 200))
    if (name === 'stock') {
      const box = async s => (await page.getByText(s, { exact: true }).first().boundingBox()), a = await box('Test Coffee Beans House'), b = await box('137,981')
      check(`${label}: name and amount are not on top of each other`, a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, JSON.stringify([a, b]))
    }
    if (name === 'staff') {
      check(`${label}: nobody is called absent for having no line yet today`, !/ขาด/.test(t) && t.includes('ยังไม่ลงเวลา'), t.slice(-400))
      check(`${label}: no "100% on time" for somebody who never came`, !t.includes('100%') && t.includes('80%'), t.slice(-400))
      await page.getByRole('button', { name: /วันนี้$/ }).last().click(); await page.waitForTimeout(800)
      const today = await page.locator('body').innerText()
      check(`${label}: today's list says the same`, !today.includes('ขาดงาน') && today.includes('ยังไม่ลงเวลา'), today.slice(-300))
    }
    if (name === 'employees') check(`${label}: 900 hours at work is shown as a forgotten clock-out`, t.includes('อาจลืมลงเวลาออก') && !/900 ชม/.test(t) && t.includes('1 กำลังทำงาน'), t.slice(-400))
  } catch (e) { check(label, false, String(e).slice(0, 300)) }
  await x.context.close()
}
// the server fails: said on the screen for as long as it is true, never shown as an empty list or a missing setting
async function fails(name, not) {
  const x = await openContext(browser, { signedIn: { id: id('b1'), email: 'x@local.test' }, intercept: u => u.pathname.startsWith('/rest/v1/') && { status: 500, body: { message: 'boom', code: 'XX000' } } })
  try {
    await x.page.goto(APP + PAGES[name]); await x.page.waitForTimeout(6500)
    const t = (await x.page.locator('body').innerText()).replace(/\s+/g, ' ').replace(/โหลดยอดขายวันนี้ไม่ได้: boom/, '')
    check(`${name}, server failing: said, not shown as empty`, /ไม่ได้: boom|ไม่สำเร็จ/.test(t) && !t.includes(not), t.slice(-300))
  } catch (e) { check(`${name}, server failing`, false, String(e).slice(0, 300)) }
  await x.context.close()
}
// every form an owner opens on a phone fits it
async function form(name, open) {
  const x = await openContext(browser, { size: { width: 390, height: 844 }, signedIn: { id: id('b1'), email: 'x@local.test' }, intercept })
  try {
    await x.page.goto(APP + PAGES[name]); await x.page.waitForTimeout(2500); await x.page.getByRole('button', { name: open }).first().click(); await x.page.waitForTimeout(700)
    if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/form-${name}.png`, fullPage: true })
    const cut = await x.page.evaluate(cutOff); check(`${name} 390, ${open}: the form fits`, !cut.length, JSON.stringify(cut))
  } catch (e) { check(`${name} form ${open}`, false, String(e).slice(0, 300)) }
  await x.context.close()
}
const jobs = Object.keys(PAGES).flatMap(n => [[n, 390], [n, 1440]])
const more = [
  () => fails('categories', 'ยังไม่มีหมวดหมู่'), () => fails('menu', 'ไม่พบเมนู'), () => fails('recipecost', 'ยังไม่มีวัตถุดิบ'), () => fails('stock', 'ยังไม่มีวัตถุดิบ'), () => fails('health', 'ยังไม่ได้ตั้งชื่อร้าน'),
  () => form('stock', /เพิ่มวัตถุดิบ/), () => form('stock', /รับของ/), () => form('categories', /เพิ่มหมวดหมู่/), () => form('recipecost', 'ราคาและกำไร'), () => form('recipecost', 'ต้นทุนร้าน'), () => form('menu', /เพิ่มเมนู/), () => form('employees', /เพิ่มพนักงาน/), () => form('team', /เชิญสมาชิก/),
]
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) await visit(...j); for (let j; (j = more.shift());) await j() }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all pass'); process.exit(bad ? 1 : 0)
