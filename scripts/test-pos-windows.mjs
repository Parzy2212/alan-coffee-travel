// Every window of the POS in the new look: drawer (same database calls as the classic look), customer,
// stuck bills, test mode, shortcuts, explain mode in payment; three languages, contrast and touch targets.
//   node scripts/test-pos-windows.mjs [http://localhost:3160] [screenshot folder]
import { deepStrictEqual } from 'node:assert'
import { mkdirSync } from 'node:fs'
import { launch, openPos, SHOP } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const b = (p, name) => p.getByRole('button', { name, exact: true })
const PHONE = { width: 390, height: 844 }, PC = { width: 1366, height: 768 }

// The drawer functions as far as the screen needs them
function drawer() {
  let session = null, moves = [], result = null
  const sales = { bills: 2, void_bills: 0, by_method: { cash: { bills: 1 }, transfer: { bills: 1, amount: 25000 } }, total: 55000 }
  return {
    cash_session_state: () => ({ session, carried_over: 100000, carried_from: { counted_at: '2026-01-01T10:00:00Z', counted_by: 'Noi' }, movements: moves, sales, result }),
    cash_session_open: a => { session = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: a.p_opening_cash, carried_over: 100000, opening_reason: a.p_reason, counted_at: null, counted_by: null }; return { ok: true } },
    cash_movement_add: a => { moves = [...moves, { id: 'm1', kind: a.p_kind, amount: a.p_amount, category: a.p_category, note: a.p_note, at: '2026-01-02T02:00:00Z', by: 'Noi' }]; return { ok: true } },
    cash_movement_void: () => { moves = []; return { ok: true } },
    cash_session_count: a => { session = { ...session, status: 'counted', counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' }; result = { counted: a.p_counted, expected: 150000, difference: a.p_counted - 150000, cash_sales: 30000, paid_out: 0, paid_in: 0, recounts: 0 }; return { ok: true } },
    cash_session_recount: a => { result = { ...result, counted: a.p_counted, difference: a.p_counted - 150000, recounts: 1 }; return { ok: true } },
    cash_session_close: a => ({ opened_at: session.opened_at, opened_by: 'Noi', counted_at: session.counted_at, closed_at: session.counted_at, carried_over: 100000, opening_cash: session.opening_cash, opening_reason: null, sales, cash_sales: 30000, paid_out: 0, paid_in: 0, movements: moves, expected: 150000, counted: result.counted, difference: result.difference, diff_reason: a.p_diff_reason, recounts: 1, counted_by: 'Noi', closed_by: 'Noi', checked_by: null, no_checker: !a.p_manager_pin }),
  }
}

async function open(look, opts = {}) {
  const x = await openPos(browser, APP, { look, ...opts })
  const fns = drawer()
  await x.context.route(u => u.pathname.startsWith('/rest/v1/rpc/cash_'), async route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    const fn = new URL(route.request().url()).pathname.split('/').pop(), args = route.request().postDataJSON()
    x.state.rpc.push({ fn, args })
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(fns[fn](args)) })
  })
  return x
}

async function drawerRun(look) {
  const x = await open(look), { page: p, state } = x
  const pad = async digits => { for (const d of digits) await p.getByRole('dialog').locator('button', { hasText: new RegExp(`^${d}$`) }).click() }
  const boxIs = async name => look === 'new' ? p.getByRole('dialog').getByRole('button', { name }).click() : p.getByRole('dialog').getByRole('button', { name: 'PIN' }).last().click()
  const press = name => p.getByRole('dialog').getByRole('button', { name }).click()
  await p.locator('header button', { hasText: 'เปิด/ปิดกะ' }).click()
  await p.getByRole('dialog').getByText('100,000').first().waitFor()
  await boxIs('PIN ของคุณ'); await pad('1111'); await press('เริ่มกะ');
  await press(/^จ่าย(เงิน)?ออก$/); await pad('5000'); await press(look === 'new' ? 'ซื้อน้ำแข็ง' : 'ซื้อน้ำแข็ง'); await boxIs('PIN ของคนที่จ่าย'); await pad('1111'); await press('บันทึกจ่ายออก')
  await press('ยกเลิก'); await p.getByRole('dialog').getByPlaceholder('เหตุผลที่ยกเลิก (ต้องใส่)').or(p.getByRole('dialog').getByLabel('เหตุผลที่ยกเลิก (ต้องใส่)')).first().fill('ผิด'); await pad('2222'); await press('ยกเลิกรายการนี้')
  await press('นับเงินปิดกะ'); await pad('140000'); await boxIs('PIN ของคนนับ'); await pad('1111'); await press('ยืนยันยอดที่นับ')
  await press('ผู้จัดการนับซ้ำ'); await pad('150000'); await boxIs('PIN ผู้จัดการ'); await pad('2222'); await press('บันทึกยอดนับใหม่')
  await press(/อยู่คนเดียว/); await p.getByText('ปิดกะแล้ว').waitFor()
  await p.waitForTimeout(300)
  const calls = state.rpc.filter(r => r.fn.startsWith('cash_') && r.fn !== 'cash_session_state').map(r => [r.fn, r.args])
  const printed = await p.evaluate(() => window.__prints)
  check(`${look}: drawer run without page errors`, !x.errors.length, x.errors.join())
  await x.context.close()
  return { calls, printed }
}

async function look(x, name, lang) {
  const p = x.page
  await p.waitForTimeout(300)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` })
  const a = await p.evaluate(audit)
  check(`${name}: contrast 4.5:1`, !a.contrast.length, a.contrast.join(' | '))
  check(`${name}: 44px targets`, !a.small.length, a.small.join(' | '))
  check(`${name}: words stay inside their button`, !a.spill.length, a.spill.join(' | '))
  check(`${name}: no sideways scroll`, !a.wide)
  if (lang !== 'th') check(`${name}: no Thai left`, !a.thai.length, a.thai.join(' | '))
}

const WORDS = {
  th: { shift: 'นับเงิน เปิด/ปิดกะ', customer: 'ลูกค้า', add: 'เพิ่มลูกค้าใหม่', find: 'ค้นหา', phone: 'เบอร์โทรลูกค้า', close: 'ปิด', more: 'ฝึกขาย / แจ้งปัญหา', test: 'เปิดโหมดทดสอบ', keys: /ปุ่มลัด/, item: 'ครัวซองต์', stuck: /ยังไม่เข้าระบบ/, soldAgain: 'ขายใหม่แล้ว ลบบิลค้างนี้' },
  lo: { shift: 'ນັບເງິນ ເປີດ/ປິດກະ', customer: 'ລູກຄ້າ', add: 'ເພີ່ມລູກຄ້າໃໝ່', find: 'ຄົ້ນຫາ', phone: 'ເບີໂທລູກຄ້າ', close: 'ປິດ', more: 'ຝຶກຂາຍ / ແຈ້ງບັນຫາ', test: 'ເປີດໂໝດທົດສອບ', keys: /ປຸ່ມລັດ/, item: 'ຄົວຊອງ', stuck: /ຍັງບໍ່ເຂົ້າລະບົບ/, soldAgain: 'ຂາຍໃໝ່ແລ້ວ ລຶບບິນນີ້' },
  en: { shift: 'Count cash, open/close shift', customer: 'Customer', add: 'Add a new customer', find: 'Search', phone: 'Customer phone number', close: 'Close', more: 'Practise / report', test: 'Turn on test mode', keys: /Keyboard shortcuts/, item: 'Butter Croissant', stuck: /not in the system/, soldAgain: 'Sold again, remove' },
}

async function windows(lang, size) {
  const x = await open('new', { lang, size }), { page: p, state } = x, w = WORDS[lang], tag = `${lang}-${size.width}`
  const phone = size.width < 700
  // a bill the server refused, kept on this device
  await p.evaluate(async shop => {
    const db = await new Promise((ok, no) => { const r = indexedDB.open('alan-offline'); r.onsuccess = () => ok(r.result); r.onerror = no })
    window.__stores = [...db.objectStoreNames]; db.close(); return shop
  }, SHOP).catch(() => {})
  const more = async name => { await b(p, w.more).click(); await p.getByRole('dialog').getByRole('button', { name }).click() }
  if (phone) await more(w.shift); else await b(p, w.shift).click()
  await p.getByRole('dialog').getByText('100,000').first().waitFor(); await look(x, `${tag}-drawer`, lang)
  await p.keyboard.press('Escape'); check(`${tag}: Esc closes the drawer`, !await p.getByRole('dialog').filter({ hasText: '100,000' }).count())
  if (phone) await p.keyboard.press('Escape')
  await p.locator('main button', { hasText: w.item }).first().click()
  if (phone) await p.locator('[class*="look_bar"] button').first().click()
  await p.locator('aside').getByRole('button', { name: w.customer, exact: true }).click()
  await p.getByLabel(w.phone).fill('02055550001'); await p.keyboard.press('Enter'); await p.getByText('Test Customer').waitFor(); await look(x, `${tag}-customer`, lang)
  await p.getByRole('button', { name: new RegExp(w.add) }).click(); await look(x, `${tag}-add-customer`, lang)
  await p.getByRole('dialog').getByRole('button', { name: w.close, exact: true }).click()
  await p.getByRole('dialog').getByRole('button', { name: w.close, exact: true }).click()
  await p.locator('aside [data-help="takeMoney"]').click()
  // explain mode inside payment: a tap explains and does nothing
  const sw = p.getByRole('dialog').locator('[data-help-ui]')
  await sw.click(); await p.locator('[data-help="payConfirm"]').click({ force: true })
  await look(x, `${tag}-pay-explain`, lang)
  check(`${tag}: explains the confirm button`, (await p.getByRole('status').filter({ has: p.locator('dl') }).count()) === 1)
  await p.locator('[data-help="quickCash"] button').first().click({ force: true }); await p.locator('[data-help="payClose"]').click({ force: true }); await p.locator('[data-help="payMethod"] button').last().click({ force: true })
  check(`${tag}: nothing happened while explaining`, !state.rpc.some(r => r.fn === 'checkout_order') && await p.locator('[data-help="quickCash"]').isVisible())
  await p.keyboard.press('Escape'); check(`${tag}: Esc ends explaining, payment stays`, await p.locator('[data-help="quickCash"]').isVisible() && !await p.locator('[class*="look_helpBar"]').count())
  await p.locator('[data-help="payClose"]').click()
  if (phone && await p.locator('aside').isVisible()) await p.locator('aside button').first().click()
  await more(w.keys); await look(x, `${tag}-shortcuts`, lang); await p.keyboard.press('Escape')
  await more(w.test); await look(x, `${tag}-testpin`, lang)
  await p.locator('input[type=password]').fill('1234'); await p.keyboard.press('Enter')
  // the item from above is still on the bill: Enter is answered, and practice mode does not start over a real bill
  await p.getByRole('dialog').getByRole('alert').waitFor(); await look(x, `${tag}-testpin-refused`, lang)
  check(`${tag}: test mode does not start with items on the bill`, !state.rpc.some(r => r.fn === 'pos_test_mode_start'))
  check(`${tag}: no page errors`, !x.errors.length && !state.unknown.length, [...x.errors, ...state.unknown].join())
  await x.context.close()
}

// adding a customer whose phone is known already must not wipe the tags on file; chosen tags are still sent
async function knownCustomer(look) {
  const x = await openPos(browser, APP, { look }), { page: p, state } = x
  const add = async pick => {
    await p.getByRole('button', { name: look === 'new' ? 'ลูกค้า' : /เลือกลูกค้า/, exact: look === 'new' }).first().click()
    await p.getByRole('button', { name: /เพิ่มลูกค้าใหม่/ }).click()
    await p.locator('input[type=tel]').last().fill('02055550001')
    await (look === 'new' ? p.getByLabel('ชื่อ', { exact: false }).last() : p.getByPlaceholder('ชื่อลูกค้า')).fill('Test Customer')
    if (pick) await p.getByRole('button', { name: pick, exact: true }).click()
    const answer = p.waitForResponse(r => r.url().endsWith('/rpc/crm_upsert_customer') && r.request().method() === 'POST')
    await p.getByRole('button', { name: /^บันทึก/ }).last().click()
    return (await answer).json()
  }
  const kept = await add()
  check(`${look}: adding a known phone without choosing tags keeps the tags on file`, JSON.stringify(kept.tags) === '["VIP"]', JSON.stringify(state.rpc.at(-1)))
  await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
  check(`${look}: a chosen tag is saved`, JSON.stringify((await add('นักท่องเที่ยว')).tags) === '["นักท่องเที่ยว"]', JSON.stringify(state.rpc.at(-1)))
  await x.context.close()
}
// the cursor stays in the form that was opened last: the search box behind it once took it back and got the phone number
async function cursorStays(look) {
  const { page: p, context } = await openPos(browser, APP, { look })
  const at = await p.evaluate(async () => {
    const real = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...rest) => real(f, (ms ?? 0) + 200, ...rest) // a busy tablet: timers come late
    const button = re => [...document.querySelectorAll('button')].find(b => re.test(b.innerText.trim())), until = async f => { const end = Date.now() + 8000; while (!f()) { if (Date.now() > end) throw new Error('not shown: ' + f); await new Promise(requestAnimationFrame) } return f() }
    button(/^(👤 ?)?(เลือก)?ลูกค้า/).click(); (await until(() => button(/เพิ่มลูกค้าใหม่/))).click()
    const phone = await until(() => [...document.querySelectorAll('input[type=tel]')].at(-1)); phone.focus()
    await new Promise(r => real(r, 500)); return document.activeElement === phone ? 'phone' : document.activeElement.placeholder || document.activeElement.tagName
  })
  check(`${look}: the cursor stays on the new customer's phone`, at === 'phone', at)
  await context.close()
}
for (const look of ['new', 'classic']) await cursorStays(look).catch(e => check(`${look} cursor finished`, false, String(e.stack).slice(0, 600)))
for (const look of ['new', 'classic']) await knownCustomer(look).catch(e => check(`${look} known customer finished`, false, String(e.stack).slice(0, 900)))

const [classic, fresh] = [await drawerRun('classic').catch(e => (check('classic drawer finished', false, String(e.stack).slice(0, 900)), null)), await drawerRun('new').catch(e => (check('new drawer finished', false, String(e.stack).slice(0, 900)), null))]
if (classic && fresh) {
  let why = ''
  // the request id is new for every entry: only that there is one is the same
  const plain = calls => calls.map(([fn, args]) => [fn, 'p_request_id' in args ? { ...args, p_request_id: /^[0-9a-f-]{36}$/.test(args.p_request_id) } : args])
  try { deepStrictEqual(plain(fresh.calls), plain(classic.calls)) } catch (e) { why = e.message.slice(0, 700) }
  check(`drawer: the same ${classic.calls.length} database calls in both looks`, !why && classic.calls.length === 6, why || JSON.stringify(classic.calls))
  check('drawer: the summary prints in both looks', classic.printed === fresh.printed, `${classic.printed} ${fresh.printed}`)
}
for (const [lang, size] of [['th', PHONE], ['lo', PHONE], ['en', PC], ['th', PC]]) await windows(lang, size).catch(e => check(`${lang}-${size.width} finished`, false, String(e.stack).slice(0, 900)))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
