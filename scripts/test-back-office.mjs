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
const ENGLISH = /\b(orders?|cups|just now|min ago|yesterday|avg|ready to brew|good afternoon|wrapping up|dashboard|live feed|highlights|top seller|peak hour|this week|performance|customization|stock check|bulk import|solo mode|enable team|kiosk|no orders yet|snapshot|close|margin|template|reorder point)\b/i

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
const session = { signedIn: { id: id('b1'), email: 'x@local.test' } }
const BASE = { id: id('d1'), name: 'Test Milk Mix', unit: 'ml', yield_qty: 100 }
// saving a base recipe replaces its lines, so a form that could not read them must not open
async function baseUnread() {
  const x = await openContext(browser, { ...session, intercept: (u, q) => u.pathname.endsWith('/recipe_bases') ? { status: 200, body: [BASE] }
    : u.pathname.endsWith('/recipe_base_ingredients') && u.searchParams.has('base_id') ? { status: 500, body: { message: 'boom', code: 'XX000' } } : intercept(u, q) }), { page } = x
  await page.goto(APP + PAGES.recipecost); await page.getByRole('button', { name: 'สูตรพื้นฐาน' }).click(); await page.getByRole('button', { name: 'แก้ไข', exact: true }).click(); await page.waitForTimeout(4500)
  const t = await page.locator('body').innerText()
  check('base recipe whose lines cannot be read: said, and no empty form to save', t.includes('เปิดสูตรไม่ได้: boom') && !await page.getByRole('button', { name: 'บันทึกสูตร' }).count(), t.slice(-300)); await x.context.close()
}
// the database refuses to delete one that a menu uses: its lines must still be there afterwards
async function baseInUse() {
  const gone = [], x = await openContext(browser, { ...session, intercept: (u, q) => {
    if (q.method() === 'DELETE') { gone.push(u.pathname); return u.pathname.endsWith('/recipe_bases') ? { status: 409, body: { code: '23503', message: 'violates foreign key' } } : { status: 204, body: null } }
    return u.pathname.endsWith('/recipe_bases') ? { status: 200, body: [BASE] } : intercept(u, q) } }), { page } = x
  await page.goto(APP + PAGES.recipecost); await page.getByRole('button', { name: 'สูตรพื้นฐาน' }).click(); await page.getByRole('button', { name: 'ลบ', exact: true }).click(); await page.waitForTimeout(1200)
  const t = await page.locator('body').innerText()
  check('base recipe a menu uses: not deleted, not emptied, said why', gone.length === 1 && gone[0].endsWith('/recipe_bases') && t.includes('มีเมนูใช้สูตรพื้นฐานนี้อยู่'), gone.join() + t.slice(-200)); await x.context.close()
}
async function retryKeepsForm() {
  let down = true
  const x = await openContext(browser, { ...session, intercept: (u, q) => down && u.pathname.endsWith('/recipe_base_ingredients') ? { status: 500, body: { message: 'boom', code: 'XX000' } } : intercept(u, q) }), { page } = x
  await page.goto(APP + PAGES.recipecost); await page.getByRole('button', { name: 'สูตรพื้นฐาน' }).click(); await page.getByRole('button', { name: /สร้างสูตรพื้นฐาน/ }).click()
  const name = page.getByPlaceholder('เช่น นมมิกซ์, ไซรัปวนิลา'); await name.fill('Test Syrup'); await page.getByRole('alert').first().waitFor({ timeout: 15000 }); down = false
  await page.getByRole('button', { name: 'ลองใหม่' }).click(); await page.waitForTimeout(2000)
  check('"try again" keeps a half-typed base recipe', await name.count() > 0 && await name.inputValue() === 'Test Syrup' && !await page.getByRole('button', { name: 'ลองใหม่' }).count()); await x.context.close()
}
// the card says "maybe forgot to clock out": its history says the same, however old the line is
async function forgottenHistory() {
  const asked = [], x = await openContext(browser, { ...session, intercept: (u, q) => { if (u.pathname.endsWith('/employee_shifts')) asked.push(decodeURIComponent(u.search)); return intercept(u, q) } }), { page } = x
  await page.goto(APP + PAGES.employees); await page.getByText('Test Person B').waitFor(); await page.getByRole('button', { name: '⋮' }).nth(1).click(); await page.getByRole('button', { name: /ดูประวัติ/ }).click(); await page.getByText('ประวัติเวลาทำงาน — 30').waitFor(); await page.waitForTimeout(1500)
  const n = await page.getByText('อาจลืมลงเวลาออก', { exact: true }).count()
  check('history: a line open for 900 hours is a forgotten clock-out, one of 3 hours is work', n === 1 && await page.getByText('ยังทำงานอยู่').count() === 1, String(n))
  check('history: a line still open is asked for even when older than 30 days', asked.some(s => s.includes('clocked_out.is.null') && s.includes('total_minutes.eq.0') && s.includes('employee_id=eq.')), asked.join(' | ')); await x.context.close()
}
// the first row is Monday: what is saved, what the window says are that same Monday
async function scheduleDay() {
  const sent = [], x = await openContext(browser, { ...session, intercept: (u, q) => {
    if (u.pathname.endsWith('/staff')) return { status: 200, body: [{ id: id('e1'), name: 'Test Person A', name_th: null, avatar_url: null }] }
    if (u.pathname.endsWith('/staff_schedules') && q.method() === 'POST') { sent.push(q.postDataJSON()); return { status: 201, body: { id: id('g1'), ...q.postDataJSON() } } }
    return intercept(u, q) } }), { page } = x
  await page.goto(APP + PAGES.schedule); await page.getByTitle('เพิ่มพนักงาน').first().click(); await page.waitForTimeout(500)
  const now = new Date(), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7), want = monday.toLocaleDateString('en-CA')
  const title = await page.getByText('กำหนดพนักงาน', { exact: true }).locator('xpath=following-sibling::*').innerText(); await page.getByRole('button', { name: /Test Person A/ }).last().click(); await page.waitForTimeout(800)
  check('schedule: a shift put on Monday is saved on Monday', sent.length === 1 && [sent[0]].flat()[0].date === want, `${JSON.stringify(sent)} want ${want}`)
  check('schedule: the window names that Monday', title.includes('จันทร์') && title.includes(String(monday.getDate())), title)
  const today = page.locator('tr', { hasText: now.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) }).first()
  check('schedule: today is marked on the right row', /วันนี้/.test(await today.innerText()), await today.innerText()); await x.context.close()
}
async function templateConfirm() {
  const x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept }), { page } = x
  await page.goto(APP + PAGES.templates); await page.getByRole('button', { name: /ใช้ชุดนี้/ }).first().click(); await page.waitForTimeout(500)
  const t = await page.locator('body').innerText(); check('quick set-up, confirm window: Thai only', !ENGLISH.test(t) && t.includes('ยืนยันการใช้ชุดนี้'), t.slice(-300)); await x.context.close()
}
// a new cake goes on the bill in one tap, a new coffee asks hot or iced, and the owner can say otherwise
async function menuKind() {
  const kinds = [cat('d1', 'Coffee', { name_th: 'กาแฟ' }), cat('d2', 'Bakery', { name_th: 'เบเกอรี่' })]
  const add = async (label, category, choose, want, refuse) => {
    const sent = [], x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept: (u, q) => {
      const t = u.pathname.replace('/rest/v1/', '')
      if (t === 'categories') return { status: 200, body: kinds }
      if (t === 'rpc/create_recipe_full') return { status: 200, body: id('d9') }
      if (t === 'recipes' && q.method() === 'PATCH') { sent.push([u.searchParams.get('id'), q.postDataJSON()]); return refuse ? { status: 500, body: { message: 'made-up failure' } } : { status: 200, body: [{ id: id('d9') }] } }
      return intercept(u, q) } }), { page } = x
    await page.goto(APP + PAGES.menu); await page.getByRole('button', { name: /เพิ่มเมนู/ }).first().click()
    await page.getByPlaceholder('เช่น กาแฟลาเต้...').fill('เมนูทดสอบ'); await page.getByRole('button', { name: category, exact: true }).click()
    if (choose) await page.getByRole('button', { name: choose }).click()
    check(`${label}: the form shows what will happen`, await page.getByRole('button', { name: want ? /^เครื่องดื่ม/ : /^อาหาร ขนม/ }).getAttribute('aria-pressed') === 'true')
    if (SHOTS && !choose) await page.screenshot({ path: `${SHOTS}/menu-kind-${want}.png`, fullPage: true })
    await page.getByRole('button', { name: /ถัดไป/ }).click(); await page.getByPlaceholder('0', { exact: true }).fill('20000')
    check(`${label}: price step, nothing cut off`, !(await page.evaluate(cutOff)).length, JSON.stringify(await page.evaluate(cutOff)))
    const saveBox = await page.getByRole('button', { name: '✓ บันทึก', exact: true }).boundingBox(); check(`${label}: the save button is inside the screen`, saveBox.x >= 0 && saveBox.x + saveBox.width <= 375, JSON.stringify(saveBox))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/menu-price.png`, fullPage: true })
    await page.getByRole('button', { name: '✓ บันทึก', exact: true }).click()
    const said = page.getByText(refuse ? /ยังตั้งเป็นอาหารไม่ได้/ : 'เพิ่มเมนูสำเร็จ'); await said.waitFor({ timeout: 5000 })
    check(`${label}: saved like that`, JSON.stringify(sent) === JSON.stringify(want ? [] : [[`eq.${id('d9')}`, { requires_customization: false }]]), JSON.stringify(sent)); await x.context.close()
  }
  await add('new cake', 'เบเกอรี่', null, false); await add('new coffee', 'กาแฟ', null, true); await add('bakery item the owner calls a drink', 'เบเกอรี่', /^เครื่องดื่ม/, true)
  await add('new cake, setting refused', 'เบเกอรี่', null, false, true)
}
// the categories do not load: said, and the button works again
async function importNoCategories() {
  const x = await openContext(browser, { ...session, size: { width: 1440, height: 900 }, intercept: (u, q) => u.pathname === '/rest/v1/categories' ? { status: 500, body: { message: 'made-up failure' } } : intercept(u, q) }), { page } = x
  await page.goto(APP + PAGES.import); await page.locator('[data-cell="0-0"]').fill('Test Cake'); await page.locator('[data-cell="0-1"]').fill('20000')
  const send = page.getByRole('button', { name: /นำเข้า.*รายการ|นำเข้า 1/ }).last(); await send.click(); await page.waitForTimeout(800)
  check('import, categories fail: said, can press again', (await page.locator('body').innerText()).includes('โหลดหมวดหมู่ไม่ได้') && await send.isEnabled(), (await page.locator('body').innerText()).slice(-300)); await x.context.close()
}
// looking for the ingredient first must not throw away what was typed
async function stockKeepsForm() {
  const x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept }), { page } = x
  await page.goto(APP + PAGES.stock); const open = page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }); await open.click()
  const field = page.locator('input:not([aria-label="ค้นหาวัตถุดิบ"]):not([type=checkbox]):not([type=file])').first(); await field.fill('พิมพ์ค้างไว้')
  await page.getByRole('button', { name: /ค้นหาของเดิม/ }).click(); await open.click()
  check('new ingredient: what was typed is still there after looking for the old one', await field.inputValue() === 'พิมพ์ค้างไว้', await field.inputValue())
  await page.getByRole('button', { name: 'ยกเลิก', exact: true }).click(); await open.click()
  check('new ingredient: cancelled text does not come back on the next one', await field.inputValue() === '', await field.inputValue()); await x.context.close()
}
// price and "food" are two commands: when "food" is refused the price must not be saved either, and nothing typed is lost
async function menuHalfSaved() {
  let price = 30000
  const x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept: (u, q) => {
    const t = u.pathname.replace('/rest/v1/', ''), one = u.searchParams.get('id')?.startsWith('eq.')
    if (t === 'rpc/get_menu_with_stats') return { status: 200, body: [{ id: id('d9'), product_name: 'Test Cake', product_name_th: 'เค้กทดสอบ', product_name_lo: null, price_lak: price, is_active: true, is_archived: false, is_seasonal: false, allergens: [], cost_per_cup_lak: 12000 }] }
    if (t === 'rpc/get_menu_costs') return { status: 200, body: [{ recipe_id: id('d9'), variant_id: id('da'), kind: 'default', price_lak: price, is_active: true, line_count: 1, cost_less: 12000, cost_normal: 12000, cost_more: 12000, cost_none: 12000 }] }
    if (t === 'rpc/update_recipe_full') { price = q.postDataJSON().p_price; return { status: 200, body: null } }
    if (t === 'recipes' && q.method() === 'PATCH') return { status: 500, body: { message: 'made-up failure' } }
    if (t === 'recipes') return { status: 200, body: one ? { cost_per_cup_lak: 12000 } : [{ id: id('d9'), requires_customization: true }] }
    return intercept(u, q) } }), { page } = x
  // a busy tablet: what waits "0 ms" comes after the first keys
  await x.context.addInitScript(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms || 500, ...a) })
  await page.goto(APP + PAGES.menu); const edit = page.getByRole('button', { name: /แก้ไข/ }).first(); await edit.click()
  await page.getByRole('button', { name: /^อาหาร ขนม/ }).click(); await page.getByRole('button', { name: /ถัดไป/ }).click()
  const field = page.getByPlaceholder('0', { exact: true }), save = page.getByRole('button', { name: '✓ บันทึก', exact: true })
  const kept = []
  for (const [amount, enter] of [['18000', () => field.click()], ['25000', () => field.focus()], ['30000', () => field.click()]]) { await enter(); await page.keyboard.type(amount); await field.blur(); kept.push(await field.inputValue()) }
  await field.click(); await field.click({ position: { x: 5, y: 30 } }); await page.keyboard.type('1'); await field.blur(); kept.push(await field.inputValue())
  check('price typed over the old one replaces it, and a second tap edits it', kept.join(' ') === '18,000 25,000 30,000 130,000', kept.join(' '))
  await field.fill('18000'); const at = (await save.boundingBox()).y; await field.blur(); await page.waitForTimeout(400)
  check('low profit: said, and the save button stays under the finger', await page.getByText(/ต่ำกว่า 40%/).count() === 1 && (await save.boundingBox()).y === at, `${at} -> ${(await save.boundingBox()).y}`)
  await save.click(); await page.getByText(/ยังไม่ได้บันทึก/).first().waitFor({ timeout: 5000 }); await page.waitForTimeout(500)
  check('"food" refused: the price is not saved alone, and stays in the form', price === 30000 && (await field.inputValue()).replace(/\D/g, '') === '18000', `${price} ${await field.inputValue()}`); await x.context.close()
}
// "yesterday" shows yesterday's figures only: what cannot be limited to that day is not on the screen
async function yesterdayOnly() {
  const asked = [], x = await openContext(browser, { ...session, intercept: (u, q) => { if (u.pathname.startsWith('/rest/v1/rpc/') && q.method() === 'POST') asked.push([u.pathname.split('/').pop(), q.postDataJSON()]); return intercept(u, q) } }), { page } = x
  await page.goto(APP + PAGES.dashboard); await page.getByText('ยอดขาย (วันนี้)').waitFor(); asked.length = 0
  await page.getByRole('button', { name: 'เมื่อวาน', exact: true }).click(); await page.getByText('ยอดขาย (เมื่อวาน)').waitFor(); await page.waitForTimeout(800)
  const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' }), t = await page.locator('body').innerText()
  const sales = asked.filter(a => a[0] === 'sales_summary'), hours = asked.filter(a => a[0] === 'get_hourly_sales')
  check('yesterday: sales and hours are asked for that day', sales.length > 0 && sales.every(a => a[1].p_from === y && a[1].p_to === y) && hours.length > 0 && hours.every(a => a[1].p_date === y), JSON.stringify(asked))
  check('yesterday: nothing counted over other days is shown', !asked.some(a => /customization|queue_performance|stock_value/.test(a[0])) && !/จากเมื่อวาน|ลูกค้าสั่งแบบไหน —|สต็อก & วัตถุดิบ|ช่วงเวลาที่ขาย —|บิลวันนี้|\(วันนี้\)/i.test(t) && t.includes('ดูย้อนเฉพาะเมื่อวานไม่ได้'), t.slice(0, 900))
  await x.context.close()
}
// each tab is a step for Back; typed text stays, and leaving the page with it is asked about
async function backBetweenTabs() {
  const x = await openContext(browser, { ...session, intercept }), { page } = x
  await page.goto(APP + PAGES.dashboard); const menu = page.getByRole('navigation', { name: 'เมนูหลัก' })
  await menu.getByRole('link', { name: /วัตถุดิบ$/ }).click(); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click()
  const field = page.getByPlaceholder('Fresh Milk'); await field.fill('พิมพ์ค้างไว้')
  await menu.getByRole('link', { name: /หมวดหมู่$/ }).click(); await page.getByRole('button', { name: '+ เพิ่มหมวดหมู่' }).waitFor()
  await page.goBack(); await field.waitFor({ timeout: 5000 })
  check('Back: the tab before, with what was typed', new URL(page.url()).search === '?tab=stock' && await field.inputValue() === 'พิมพ์ค้างไว้', page.url())
  await page.goBack(); await page.waitForTimeout(800)
  check('Back again: the first tab, still in the back office', new URL(page.url()).pathname === '/cafe' && !new URL(page.url()).search && await page.getByText('ยอดขาย (วันนี้)').isVisible(), page.url())
  await page.goForward(); await field.waitFor({ timeout: 5000 })
  let asked = 0; page.on('dialog', d => { asked++; void d.dismiss() })
  await page.evaluate(() => { location.href = '/owner' }); await page.waitForTimeout(1500)
  check('leaving with typed text: the browser asks first', asked === 1 && new URL(page.url()).pathname === '/cafe', `${asked} ${page.url()}`)
  await page.getByRole('button', { name: 'ยกเลิก', exact: true }).click(); await page.evaluate(() => { location.href = '/owner' }); await page.waitForURL('**/owner', { timeout: 5000 }).catch(() => {})
  check('leaving after the form is closed: not asked', asked === 1 && new URL(page.url()).pathname === '/owner', `${asked} ${page.url()}`); await x.context.close()
}
// Back out of the back office: the page is not always loaded anew (iPad, links inside the app), so the browser's own
// question is not enough. History is <visitor page>, /cafe, its tabs
async function backOut(ipad) {
  const x = await openContext(browser, { ...session, intercept }), { page } = x, tag = ipad ? 'no question of the browser (iPad): ' : ''
  if (ipad) await x.context.addInitScript(() => window.addEventListener('beforeunload', e => e.stopImmediatePropagation()))
  let asked = 0, answer = false; page.on('dialog', d => { asked++; void (answer ? d.accept() : d.dismiss()) })
  const menu = page.getByRole('navigation', { name: 'เมนูหลัก' }), field = page.getByPlaceholder('Fresh Milk'), where = () => { const u = new URL(page.url()); return u.pathname + u.search }
  const back = async () => { asked = 0; await page.evaluate(() => history.back()); await page.waitForTimeout(1500) }
  const open = async () => { await page.goto(APP + '/about'); await page.goto(APP + PAGES.dashboard); await page.getByText('ยอดขาย (วันนี้)').waitFor() }
  const type = async () => { await menu.getByRole('link', { name: /วัตถุดิบ$/ }).click(); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await field.fill('พิมพ์ค้างไว้') }

  await open(); await type(); await back()
  check(tag + 'Back between tabs with typed text: not asked', asked === 0 && where() === '/cafe', `${asked} ${where()}`)
  await page.evaluate(() => { window.same = true }); await back()
  check(tag + 'Back out with typed text: asked once, and stays', asked === 1 && where() === '/cafe' && await page.evaluate(() => window.same === true), `${asked} ${where()}`)
  await back(); check(tag + 'Back out again: asked again', asked === 1 && where() === '/cafe', `${asked} ${where()}`)
  await page.evaluate(() => history.forward()); await field.waitFor({ timeout: 5000 }).catch(() => {})
  check(tag + 'Forward after staying: the tab, with what was typed', where() === '/cafe?tab=stock' && await field.inputValue().catch(() => '') === 'พิมพ์ค้างไว้', where())
  await back(); answer = true; await back(); await page.waitForURL('**/about', { timeout: 5000 }).catch(() => {})
  check(tag + 'Back out, answered "leave": goes, asked only once', asked === 1 && where() === '/about', `${asked} ${where()}`)

  answer = false; await open(); await menu.getByRole('link', { name: /วัตถุดิบ$/ }).click(); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).waitFor()
  await back(); check(tag + 'nothing typed, Back: the first tab', where() === '/cafe' && asked === 0, `${asked} ${where()}`)
  await back(); await page.waitForURL('**/about', { timeout: 5000 }).catch(() => {})
  check(tag + 'nothing typed, Back again: out with one press, not asked', asked === 0 && where() === '/about', `${asked} ${where()}`)

  // opened straight on a tab, and loaded again in the middle
  await page.goto(APP + PAGES.stock); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await page.reload()
  await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await field.fill('พิมพ์ค้างไว้'); await back()
  check(tag + 'opened on a tab, loaded again, Back: asked once, and stays', asked === 1 && where() === '/cafe?tab=stock' && await field.inputValue().catch(() => '') === 'พิมพ์ค้างไว้', `${asked} ${where()}`)
  // out and in again with Forward: the question is still there
  answer = true; await back(); await page.waitForURL('**/about', { timeout: 5000 }).catch(() => {}); await page.evaluate(() => history.forward()); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await field.fill('พิมพ์อีก')
  answer = false; await back(); check(tag + 'out and in again with Forward, typed, Back: asked, and stays', asked === 1 && where() === '/cafe?tab=stock', `${asked} ${where()}`)
  await x.context.close()
}
// a line added to a recipe leaves no typed text behind
async function backOutOfRecipe() {
  const x = await openContext(browser, { ...session, intercept: (u, q) => { const rows = { recipe_bases: [BASE], recipes: [{ id: id('d9'), product_name: 'Test Latte', product_name_th: null, price_lak: 25000 }], inventory: [{ id: id('f1'), name: 'Test Coffee Beans', name_th: null, unit: 'g', cost_per_unit: 250, current_qty: 100 }] }[u.pathname.split('/').pop()]; return rows ? { status: 200, body: rows } : intercept(u, q) } }), { page } = x
  let asked = 0; page.on('dialog', d => { asked++; void d.dismiss() })
  await x.context.addInitScript(() => window.addEventListener('beforeunload', e => e.stopImmediatePropagation()))
  const back = async () => { asked = 0; await page.evaluate(() => history.back()); await page.waitForTimeout(1500); return `${asked} ${new URL(page.url()).pathname}` }
  const open = async () => { await page.goto(APP + '/about'); await page.goto(APP + PAGES.recipecost); await page.getByRole('button', { name: 'สูตรพื้นฐาน', exact: true }).first().waitFor() }
  await open(); await page.getByRole('button', { name: 'สร้างสูตร', exact: true }).click(); await page.getByRole('button', { name: '➕ วัตถุดิบ' }).click(); await page.getByText('สูตรยังไม่ได้บันทึก').waitFor()
  let r = await back(); check('line added to a menu recipe, Back: asked, and stays', r === '1 /cafe', r)
  await open(); await page.getByRole('button', { name: 'สูตรพื้นฐาน', exact: true }).first().click(); await page.getByRole('button', { name: 'แก้ไข', exact: true }).click(); await page.getByRole('button', { name: 'บันทึกสูตร' }).waitFor()
  await page.getByRole('button', { name: '+ เพิ่มวัตถุดิบ' }).click()
  r = await back(); check('line added to a base recipe, Back: asked, and stays', r === '1 /cafe', r)
  await open(); await page.getByRole('button', { name: 'สูตรพื้นฐาน', exact: true }).first().click(); await page.getByRole('button', { name: 'แก้ไข', exact: true }).click(); await page.getByRole('button', { name: 'บันทึกสูตร' }).waitFor()
  r = await back(); check('base recipe opened, nothing changed, Back: not asked', r === '0 /about', r); await x.context.close()
}
// settings changed without typing in a field that is still there: links inside the page and signing out ask too
async function settingsLeave() {
  let settings = { payment_banks: '[]', receipt_show_staff: 'true' }, refuse = false
  const x = await openContext(browser, { ...session, intercept: (u, q) => {
    if (u.pathname.endsWith('/rpc/get_site_settings')) return { status: 200, body: settings }
    if (/update_(site|payment)_setting$/.test(u.pathname)) { if (refuse) return { status: 400, body: { message: 'boom', code: 'P0001' } }; const a = q.postDataJSON(); settings = { ...settings, [a.p_key]: a.p_value }; return { status: 200, body: null } }
    return intercept(u, q) } }), { page } = x
  let asked = 0, answer = false; page.on('dialog', d => { asked++; void (answer ? d.accept() : d.dismiss()) })
  const vip = page.locator('a[href="/shop/settings/loyalty"]:visible'), save = page.getByRole('button', { name: 'บันทึกทั้งหมด', exact: true }), staff = page.getByRole('switch', { name: 'ชื่อพนักงาน' })
  const open = async () => { await page.goto(APP + PAGES.settings); await vip.waitFor({ timeout: 20000 }) }
  const addBank = async () => { await open(); await page.getByRole('button', { name: /เพิ่มธนาคาร/ }).click(); await page.getByPlaceholder('BCEL, LDB, KBank...').fill('Test Bank'); await page.getByRole('button', { name: '+ เพิ่ม', exact: true }).click(); await page.getByText('Test Bank').waitFor() }
  const change = async () => { await open(); await staff.click() }
  const stays = async (what, leave, again) => {
    asked = 0; await leave(); await page.waitForTimeout(1200); const here = new URL(page.url()).pathname === '/cafe'
    check(`${what}: asked once, and stays`, asked === 1 && here, `${asked} ${page.url()}`); if (!here) await again()
  }
  const signOut = async () => { const b = page.getByRole('button', { name: /ออกจากระบบ/ }); if (!await b.count()) await page.getByRole('button', { name: /x@local\.test/ }).click(); await b.click() }
  await addBank()
  await stays('bank added, not saved, VIP page', () => vip.click(), addBank)
  await stays('bank added, not saved, another page', () => page.evaluate(() => { location.href = '/owner' }), addBank)
  await stays('bank added, not saved, link to the POS', () => page.getByRole('link', { name: /หน้าขาย/ }).filter({ visible: true }).first().click(), addBank)
  await stays('bank added, not saved, sign out', signOut, addBank)
  check('sign out refused: still signed in', await page.evaluate(() => !!localStorage.getItem('alan_pos_session')))
  refuse = true; await save.click(); await page.getByText(/บันทึกไม่สำเร็จ/).waitFor(); refuse = false
  await stays('saving failed, VIP page', () => vip.click(), addBank)
  await save.click(); await page.getByText(/บันทึกไม่สำเร็จ/).waitFor({ state: 'detached' }); await page.waitForTimeout(500); asked = 0; await vip.click(); await page.waitForURL('**/shop/settings/loyalty', { timeout: 8000 }).catch(() => {})
  check('saved: the VIP page opens without a question', asked === 0 && page.url().endsWith('/loyalty') && settings.payment_banks.includes('Test Bank'), `${asked} ${page.url()}`)
  await change(); await stays('switch changed, VIP page', () => vip.click(), change)
  await staff.click(); asked = 0; await vip.click(); await page.waitForURL('**/shop/settings/loyalty', { timeout: 8000 }).catch(() => {})
  check('switch put back: not asked', asked === 0 && page.url().endsWith('/loyalty'), `${asked} ${page.url()}`)
  await change(); answer = true; asked = 0; await page.getByRole('link', { name: /หน้าขาย/ }).filter({ visible: true }).first().click(); await page.waitForURL('**/pos', { timeout: 8000 }).catch(() => {})
  check('answered "leave": goes, asked only once', asked === 1 && page.url().endsWith('/pos'), `${asked} ${page.url()}`)
  // a backup with shop costs reloads the page by itself: what is still unsaved elsewhere is asked about, else no question
  const restore = async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ shop_name: 'From Backup', cost_cup_lid: '900' })) })
    asked = 0; await page.evaluate(() => { window.before = true }); await page.getByRole('button', { name: /ยืนยันนำเข้า/ }).click(); await page.waitForTimeout(2500)
    return page.evaluate(() => !window.before)
  }
  answer = false; await open(); let reloaded = await restore(); check('backup used, nothing else unsaved: reloads without a question', reloaded && asked === 0 && settings.cost_cup_lid === '900', `${reloaded} ${asked}`); delete settings.cost_cup_lid
  await open(); const menu = page.getByRole('navigation', { name: 'เมนูหลัก' })
  await menu.getByRole('link', { name: /วัตถุดิบ$/ }).click(); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await page.getByPlaceholder('Fresh Milk').fill('พิมพ์ค้างไว้')
  await menu.getByRole('link', { name: /ตั้งค่าร้าน$/ }).click(); reloaded = await restore(); check('backup used, text typed on another tab: asked, and it stays', !reloaded && asked === 1 && await page.getByPlaceholder('Fresh Milk').inputValue() === 'พิมพ์ค้างไว้' && settings.cost_cup_lid === undefined, `${reloaded} ${asked} ${settings.cost_cup_lid}`)
  answer = true; await open(); answer = false; await page.getByRole('button', { name: /เพิ่มธนาคาร/ }).click(); await page.getByPlaceholder('BCEL, LDB, KBank...').fill('Half Bank'); await save.click(); await page.getByText('บันทึกแล้ว').waitFor()
  await stays('bank typed but "add" not pressed, then everything saved', () => vip.click(), open)
  answer = true; await change(); asked = 0; const went = []; page.on('framenavigated', f => { if (f === page.mainFrame()) went.push(new URL(f.url()).pathname) })
  await signOut(); await page.waitForURL(u => u.pathname !== '/cafe', { timeout: 8000 }).catch(() => {}); await page.locator('#login-password').waitFor({ timeout: 8000 }).catch(() => {})
  check('signed out: the sign-in page, never the visitor site (it has no way back to the POS)', went.length > 0 && went.every(p => p === '/login'), went.join(' '))
  check('sign out answered "leave": signed out, asked only once', asked === 1 && new URL(page.url()).pathname === '/login' && await page.evaluate(() => !localStorage.getItem('alan_pos_session')), `${asked} ${page.url()}`); await x.context.close()
}
// part of the data unread: no score, what could not be checked is named, and "try again" gives one
async function healthUnread() {
  let down = true
  const x = await openContext(browser, { ...session, intercept: (u, q) => down && u.pathname.endsWith('/inventory') ? { status: 500, body: { message: 'boom', code: 'XX000' } } : intercept(u, q) }), { page } = x
  await page.goto(APP + PAGES.health); const retry = page.getByRole('button', { name: 'ลองใหม่' }); await retry.waitFor({ timeout: 20000 })
  let t = await page.locator('body').innerText()
  check('health check without data: no score, says what was not checked', !/\d+\/100/.test(t) && t.includes('ตรวจไม่ได้: สต็อกวัตถุดิบ'), t.slice(0, 500))
  down = false; await retry.click(); await page.getByText(/\d+\/100/).waitFor({ timeout: 10000 }).catch(() => {}); t = await page.locator('body').innerText()
  check('health check, tried again: scored', /\d+\/100/.test(t) && !await retry.count(), t.slice(0, 500)); await x.context.close()
}
async function scheduleUnread() {
  let down = true
  const x = await openContext(browser, { ...session, intercept: (u, q) => down && u.pathname.endsWith('/staff_schedules') ? { status: 500, body: { message: 'boom', code: 'XX000' } } : intercept(u, q) }), { page } = x
  await page.goto(APP + PAGES.schedule); const retry = page.getByRole('button', { name: 'ลองใหม่' }); await retry.waitFor({ timeout: 20000 })
  const t = await page.locator('body').innerText()
  check('schedule unread: said, no empty week, nothing to copy onto it', t.includes('โหลดตารางงานไม่ได้: boom') && !t.includes('ว่างเปล่า') && !await page.locator('table:visible').count() && await page.getByRole('button', { name: /คัดลอกสัปดาห์/ }).isDisabled(), t.slice(-400))
  down = false; await retry.click(); await page.getByText('ว่างเปล่า:').waitFor({ timeout: 10000 }).catch(() => {})
  check('schedule, tried again: the week is shown', await page.locator('table:visible').count() === 1 && !await retry.count()); await x.context.close()
}
// on a phone everything that is pressed in the back office is 44x44 or more
async function touchSizes() {
  for (const name of ['dashboard', 'menu', 'categories', 'stock', 'settings', 'staff', 'schedule', 'health', 'import', 'templates', 'recipecost']) {
    const x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept }), { page } = x
    await page.goto(APP + PAGES[name]); await page.waitForTimeout(3000)
    const small = await page.evaluate(() => [...document.querySelectorAll('.cafe-scope :is(button, select, textarea, input:not([type=checkbox], [type=radio], [type=file]))')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5) && !e.closest('table input, .cafe-sidebar') }).map(e => `${(e.getAttribute('aria-label') || e.textContent || e.placeholder || e.tagName).trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`).slice(0, 8))
    check(`${name} 390: touch areas 44x44`, !small.length && await page.locator('.cafe-scope button:visible').count() > 0 && !/กำลังโหลด|กำลังตรวจสอบ/.test(await page.locator('body').innerText()), JSON.stringify(small)); await x.context.close()
  }
}
// the answer of a stock receipt was lost and it is saved already: red here made people receive it again
async function receivedAlready() {
  const x = await openContext(browser, { ...session, size: { width: 390, height: 844 }, intercept: (u, q) => u.pathname.endsWith('/rpc/stock_receive') ? { status: 200, body: { duplicate: true } } : intercept(u, q) }), { page } = x
  const colour = async words => { const m = page.getByText(words).first(); await m.waitFor({ timeout: 5000 }); return m.evaluate(e => getComputedStyle(e).color) }
  await page.goto(APP + PAGES.stock); await page.getByRole('button', { name: /รับของ/ }).first().click()
  await page.getByLabel(/จำนวนที่รับ/).fill('5'); await page.getByLabel(/ได้มาฟรี/).check(); await page.getByRole('button', { name: 'บันทึกรับของ' }).click()
  const saved = await colour(/รายการนี้บันทึกไว้แล้ว/)
  await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); await page.getByRole('button', { name: /^(เพิ่ม|บันทึก)/ }).last().click()
  const refused = await colour('กรุณาระบุชื่อวัตถุดิบ')
  check('stock already received is good news (green), a refusal is red', saved === 'rgb(76, 186, 127)' && refused === 'rgb(255, 77, 77)', `${saved} ${refused}`); await x.context.close()
}
const run = f => () => f().catch(e => check(f.name, false, String(e).slice(0, 300)))
const jobs = Object.keys(PAGES).flatMap(n => [[n, 390], [n, 1440]])
const more = [
  run(menuKind), run(menuHalfSaved), run(importNoCategories), run(stockKeepsForm), run(baseUnread), run(baseInUse), run(retryKeepsForm), run(forgottenHistory), run(templateConfirm), run(scheduleDay), run(yesterdayOnly), run(backBetweenTabs), run(backOut), run(backOutOfRecipe), run(function backOutIpad() { return backOut(true) }), run(settingsLeave), run(healthUnread), run(scheduleUnread), run(touchSizes), run(receivedAlready), () => fails('dashboard', 'ทำเลย'),
  () => fails('categories', 'ยังไม่มีหมวดหมู่'), () => fails('menu', 'ไม่พบเมนู'), () => fails('recipecost', 'ยังไม่มีวัตถุดิบ'), () => fails('stock', 'ยังไม่มีวัตถุดิบ'), () => fails('health', 'ยังไม่ได้ตั้งชื่อร้าน'),
  () => form('stock', /วัตถุดิบชนิดใหม่/), () => form('stock', /รับของ/), () => form('categories', /เพิ่มหมวดหมู่/), () => form('recipecost', 'ราคาและกำไร'), () => form('recipecost', 'ต้นทุนร้าน'), () => form('menu', /เพิ่มเมนู/), () => form('employees', /เพิ่มพนักงาน/), () => form('team', /เชิญสมาชิก/),
]
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) await visit(...j); for (let j; (j = more.shift());) await j() }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all pass'); process.exit(bad ? 1 : 0)
