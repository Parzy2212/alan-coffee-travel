// Opening a shift while another device sells: the database refuses the old amount, and the screen asks for a new count and
// the PIN again, so nobody opens with an amount they did not count. Closing with a difference still asks for a reason.
// A bank deposit (139) is saved through its own function, shown apart from the costs, and saves nothing without 139.
// It takes the PIN of a manager (141): the screen asks for that one, and a staff PIN is refused.
// HIDDEN=1 also checks the shift report of the finance tab; the app must then be built with 'finance' added to CAFE_TABS.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-drawer-open.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
// after the stub above, which sets what this module needs
const { openContext } = await import('./local-copy-browser.mjs')
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const DEPOSIT = 'ฝากธนาคาร / เจ้าของเก็บ', MANAGER = '2222'
// width of the till screens: SIZE=390 for a phone
const SIZE = process.env.SIZE === '390' ? { width: 390, height: 844 } : undefined
const MORE = { th: 'เพิ่มเติม', lo: 'ເພີ່ມເຕີມ', en: 'More' }
const COUNTED = { counted_at: '2026-01-01T10:00:00Z', counted_by: 'Noi' }
const W = {
  th: { shift: 'เปิด/ปิดกะ', pin: 'PIN ของคุณ', start: 'เริ่มกะ', again: 'มีบิลเงินสดเข้ามาใหม่ ยอดเปลี่ยนแล้ว นับเงินในลิ้นชักอีกครั้ง', pin4: 'ใส่ PIN 4 หลัก' },
  lo: { shift: 'ເປີດ/ປິດກະ', again: 'ມີບິນເງິນສົດເຂົ້າມາໃໝ່ ຍອດປ່ຽນແລ້ວ ນັບເງິນໃນລິ້ນຊັກອີກຄັ້ງ', pin4: 'ໃສ່ PIN 4 ຕົວ' },
  en: { shift: 'Open/close shift', again: 'A new cash sale came in and the amount changed. Count the drawer again', pin4: 'Enter the 4-digit PIN' },
}

// answers the drawer functions the way migrations 059 and 120 do
async function drawer(browser, look, lang, session) {
  const x = await openPos(browser, APP, { look, lang, size: SIZE }), calls = [], d = { cash: 500000, wait: 0, moves: [], session, result: session ? { counted: 140000, expected: 150000, difference: -10000, cash_before_open: 99999, cash_sales: 85000, paid_out: 0, paid_in: 0, recounts: 0 } : null }
  await x.context.route(u => u.pathname.startsWith('/rest/v1/rpc/cash_'), async route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    const fn = new URL(route.request().url()).pathname.split('/').pop(), args = route.request().postDataJSON()
    const answer = (body, status = 200) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
    const refuse = message => answer({ code: '22023', message }, 400)
    if (fn === 'cash_session_state') { await new Promise(ok => setTimeout(ok, d.wait)); return answer({ session: d.session, carried_over: d.cash, cash_since_count: d.cash - 500000, carried_from: COUNTED, movements: d.moves, sales: { bills: 1, void_bills: 0, by_method: { cash: { bills: 1 } }, total: 50000 }, result: d.result }) }
    calls.push({ fn, args })
    await new Promise(ok => setTimeout(ok, d.saveWait ?? 0))
    if (d.elsewhere) { // another device changed the shift before this arrived
      const { message, session, result } = d.elsewhere
      d.elsewhere = null; d.session = session; d.result = result
      return refuse(message)
    }
    if (fn === 'cash_session_open') {
      if (args.p_opening_cash !== d.cash && !args.p_reason) return refuse('REASON_REQUIRED')
      d.session = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: args.p_opening_cash, carried_over: d.cash, opening_reason: args.p_reason, counted_at: null, counted_by: null }
      return answer({ ok: true })
    }
    if (fn === 'cash_session_count') {
      d.session = { ...d.session, status: 'counted', counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' }
      const paidOut = d.moves.filter(m => m.kind === 'paid_out').reduce((a, m) => a + m.amount, 0)
      d.result = { counted: args.p_counted, expected: args.p_counted, difference: 0, cash_before_open: 0, cash_sales: 28000, paid_out: paidOut, paid_in: 0, recounts: 0 }
      return answer({ ok: true })
    }
    if (fn === 'cash_movement_void') { d.moves = d.moves.filter(m => m.id !== args.p_movement_id); return answer({ ok: true }) }
    if (fn === 'cash_deposit_add') { // 139, which fixes the kind and the category itself; 141 asks for a manager
      if (d.without139) return answer({ code: 'PGRST202', message: 'Could not find the function public.cash_deposit_add(p_amount, p_note, p_pin, p_request_id, p_shop_id) in the schema cache' }, 404)
      if (args.p_pin !== MANAGER) return answer({ ok: false, error: 'invalid_pin', ...(args.p_pin === '1111' && { need: 'manager' }) })
      d.moves.push({ id: `m${d.moves.length}`, kind: 'paid_out', amount: args.p_amount, category: DEPOSIT, note: args.p_note, at: '2026-01-02T02:00:00Z', by: 'Noi' })
      return answer({ ok: true })
    }
    if (fn === 'cash_movement_add') { // 123: an id seen before is not saved again
      const old = d.moves.find(m => m.request_id === args.p_request_id)
      if (!old) d.moves.push({ id: `m${d.moves.length}`, request_id: args.p_request_id, kind: args.p_kind, amount: args.p_amount, category: args.p_category, note: args.p_note, at: '2026-01-02T02:00:00Z', by: 'Noi' })
      if (d.loseAnswer) { d.loseAnswer = false; return route.abort() }
      return answer(old ? { ok: true, duplicate: true, saved: old } : { ok: true })
    }
    return refuse('REASON_REQUIRED')
  })
  const p = x.page, box = p.getByRole('dialog')
  // the new look keeps it behind ☰
  if (look === 'new') await p.getByRole('button', { name: MORE[lang] }).click()
  await p.getByRole('button', { name: W[lang].shift }).first().click()
  const pad = async digits => { for (const n of digits) await box.locator('button', { hasText: n === '⌫' ? /^(⌫|ลบ)$/ : new RegExp(`^${n}$`) }).click() }
  return { x, p, box, d, calls, pad }
}
const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` })

async function opening(browser, look, lang) {
  const tag = `${look} ${lang}`, w = W[lang], { x, p, box, d, calls, pad } = await drawer(browser, look, lang, null)
  const start = box.getByRole('button').filter({ hasText: { th: /เริ่มกะ/, lo: /ເລີ່ມກະ/, en: /Start/i }[lang] }).last()
  const pinBox = box.getByRole('button', { name: /PIN/ }).last()
  await box.getByText('500,000').first().waitFor()
  await pinBox.click(); await pad('1111')
  d.cash = 535000 // another device sells for 35,000 in cash
  await start.click()
  await box.getByText(w.again).waitFor()
  await box.getByText('535,000').first().waitFor()
  await shot(p, `drawer-open-${look}-${lang}`)
  await pinBox.click(); await start.click(); await box.getByText(w.pin4).first().waitFor()
  check(`${tag}: refused, new amount and message shown; a second tap opens nothing because the PIN is empty`, calls.length === 1 && !d.session, JSON.stringify(calls))
  await pad('1111'); await start.click()
  await box.getByText('535,000').first().waitFor()
  await p.waitForTimeout(300)
  check(`${tag}: after a new count and PIN the shift opens with the new amount`, d.session?.opening_cash === 535000 && calls.length === 2 && !x.errors.length, JSON.stringify([calls, x.errors]))
  await x.context.close()
}

// a slow answer must not replace what the cashier types, and a reason left from an amount that was corrected does not count
async function traps(browser, look) {
  const { x, box, d, calls, pad } = await drawer(browser, look, 'th', null), start = box.getByRole('button', { name: 'เริ่มกะ' }), pinBox = box.getByRole('button', { name: /PIN/ }).last()
  await box.getByText('500,000').first().waitFor()
  await pad('⌫⌫⌫⌫⌫⌫400000'); await box.locator('input:not([type=password]), textarea').first().fill('ฝากธนาคาร'); await pad('⌫⌫⌫⌫⌫⌫500000')
  await pinBox.click(); await pad('1111')
  d.cash = 535000; d.wait = 2000
  await start.click(); await x.page.waitForTimeout(700)
  check(`${look}: a reason that is no longer on screen is not sent`, calls.length === 1 && calls[0].args.p_reason === null && !d.session, JSON.stringify(calls))
  check(`${look}: nothing can be typed until the new amount is there`, await box.locator('button', { hasText: /^5$/ }).count() === 0)
  await box.getByText(W.th.again).waitFor(); await box.getByText('535,000').first().waitFor()
  await x.context.close()
}

// a bill sold without internet and still on this device: its cash is in the drawer, so counting waits until it is in the system
const queue = (p, bill) => p.evaluate(bill => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('pending-orders', 'readwrite'), store = tx.objectStore('pending-orders')
    if (bill) store.put(bill)
    const n = store.count()
    tx.oncomplete = () => { open.result.close(); done(n.result) }
  }
}), bill)
const BILL = { id: 'aaaaaaaa-0000-4000-8000-0000000000b1', createdAt: Date.now(), attempts: 0, lastAttempt: null, payload: { fn: 'checkout_order', args: { p_cart: [{ recipe_id: RECIPES[2].id, qty: 1, customization: null }], p_expected_total: 28000, p_payment_method: 'cash', p_amount_received: 28000, p_discount_lak: 0 } } }
async function counting(browser, look) {
  const { x, p, box, d, calls, pad } = await drawer(browser, look, 'th', { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 500000, carried_over: 500000, opening_reason: null, counted_at: null, counted_by: null })
  await box.getByRole('button', { name: /นับเงิน/ }).first().click()
  await pad('528000'); await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('1111')
  const confirm = box.getByRole('button', { name: 'ยืนยันยอดที่นับ' }), counted = () => calls.filter(c => c.fn === 'cash_session_count')
  return { x, p, box, d, calls, confirm, counted, done: () => confirm.waitFor({ state: 'detached' }) }
}
async function waitingBill(browser, look) {
  const { x, p, box, calls, confirm, counted, done } = await counting(browser, look)
  x.state.down = true; await queue(p, BILL)
  await confirm.click()
  await box.getByText('เครื่องนี้ยังมีบิลที่ไม่เข้าระบบ 1 ใบ').waitFor()
  check(`${look}: no count while a bill is still on the device`, counted().length === 0 && await queue(p) === 1, JSON.stringify(calls))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/count-waiting-${look}.png` })
  x.state.down = false
  for (let i = 0; i < 45 && await queue(p) > 0; i++) await p.waitForTimeout(1000)
  check(`${look}: the bill then goes to the system`, await queue(p) === 0)
  const sent = p.waitForResponse(r => r.url().endsWith('/rpc/cash_session_count')) // the button is gone as soon as it is pressed
  await confirm.click(); await sent; await done()
  check(`${look}: the count then goes through with the amount and PIN typed before`, counted().length === 1 && counted()[0].args.p_counted === 528000 && counted()[0].args.p_pin === '1111', JSON.stringify(calls))
  await x.context.close()
}

// a refused bill is never sent by itself: the cashier is told where to deal with it
async function refusedBill(browser, look) {
  const { x, p, box, confirm, counted } = await counting(browser, look)
  await queue(p, { ...BILL, attempts: 1, rejected: 'PRICE_CHANGED' })
  await confirm.click(); await box.getByText('กดแถบแดงบนหน้าขาย').waitFor()
  check(`${look}: a refused bill stops the count too`, counted().length === 0)
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed')))
  await p.getByRole('button', { name: /มีบิล 1 ใบยังไม่เข้าระบบ/ }).waitFor()
  check(`${look}: the strip the message names is there`, true)
  await x.context.close()
}
async function unreadableQueue(browser, look) {
  const { x, p, box, confirm, counted, done } = await counting(browser, look)
  await p.evaluate(() => { IDBDatabase.prototype.transaction = () => { throw new Error('storage broken') } })
  await confirm.click(); await box.getByText('เครื่องนี้ตรวจไม่ได้ว่ามีบิลที่ยังไม่เข้าระบบไหม').waitFor()
  check(`${look}: storage that cannot be read is said before counting`, counted().length === 0)
  await confirm.click(); await done()
  check(`${look}: and the shift can still be counted`, counted().length === 1)
  await x.context.close()
}

async function closing(browser, look) {
  const { x, box, calls, pad } = await drawer(browser, look, 'th', { id: 's1', status: 'counted', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 100000, carried_over: 100000, opening_reason: null, counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' })
  const alone = box.getByRole('button', { name: /อยู่คนเดียว/ })
  // 100,000 + 85,000 - 150,000 expected: 35,000 was sold before the opening, whatever the server works out later
  await alone.waitFor(); const lines = await box.innerText()
  check(`${look}: the lines add up to the expected cash`, /หักเงินสดก่อนเปิดกะ[^\n]*\n?\s*−35,000/.test(lines) && !lines.includes('99,999'), lines.slice(0, 400))
  await alone.click(); await box.getByText('เงินขาดหรือเกิน ต้องใส่เหตุผล').waitFor()
  check(`${look}: closing with a difference asks for a reason first`, calls.length === 0)
  const why = box.locator('input:not([type=password]), textarea').first()
  await why.fill('ทอนผิด')
  await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('1111'); await alone.click()
  await box.getByText('ต้องใส่เหตุผล', { exact: true }).waitFor()
  check(`${look}: a refused close keeps its own message and the typed reason`, await why.inputValue() === 'ทอนผิด' && calls.length === 1 && calls[0].args.p_diff_reason === 'ทอนผิด' && await box.getByText(W.th.again).count() === 0, JSON.stringify(calls))
  await x.context.close()
}

// the money is saved but the answer gets lost: the next try must not save it again
async function lostAnswer(browser, look) {
  const { x, box, d, calls, pad } = await drawer(browser, look, 'th', { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 450000, carried_over: 450000, opening_reason: null, counted_at: null, counted_by: null })
  const fill = async amount => {
    await box.getByRole('button', { name: /จ่ายออก|จ่ายเงินออก/ }).first().click()
    await pad(amount); await box.getByRole('button', { name: 'ซื้อน้ำแข็ง' }).click()
    await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('1111')
  }
  const save = () => box.getByRole('button', { name: /^บันทึก/ }).last().click()
  await fill('50000'); d.loseAnswer = true; await save()
  await box.getByText(/ต่ออินเทอร์เน็ตไม่ได้/).waitFor()
  const told = box.getByText(/ครั้งก่อนบันทึกไปแล้ว/)
  await save(); await told.waitFor(); await box.getByText('50,000').first().waitFor()
  check(`${look}: tapping again after a lost answer saves one entry`, d.moves.length === 1 && calls.length === 2 && calls[0].args.p_request_id === calls[1].args.p_request_id, JSON.stringify(calls))
  await fill('50000'); await save(); await box.getByText(/2 รายการ|50,000/).first().waitFor()
  check(`${look}: a second real entry of the same amount is saved`, d.moves.length === 2, JSON.stringify(d.moves))
  await fill('20000'); d.loseAnswer = true; await save(); await box.getByText(/ต่ออินเทอร์เน็ตไม่ได้/).waitFor()
  await box.getByRole('button', { name: /ย้อนกลับ/ }).click(); await fill('30000'); await save()
  await told.waitFor()
  check(`${look}: something else typed after a lost answer: says the first is saved and this one is not`, d.moves.length === 3 && d.moves[2].amount === 20000 && (await box.innerText()).includes('20,000'), JSON.stringify(d.moves))
  await fill('30000'); await save(); await box.getByText('30,000').first().waitFor()
  check(`${look}: entered again it is saved, and the message is gone`, await told.count() === 0 && d.moves.length === 4 && d.moves[3].amount === 30000, JSON.stringify(d.moves))
  await x.context.close()
}

const D = {
  th: { manager: 'PIN ผู้จัดการ', payer: 'PIN ของคนที่จ่าย', needManager: 'ใส่ PIN ผู้จัดการ 4 หลัก', wrong: 'PIN ไม่ถูกต้อง', notManager: 'PIN นี้ไม่ใช่ของผู้จัดการ', back: 'ย้อนกลับ', edit: 'แก้ยอด', out: /^(จ่ายออก|จ่ายเงินออก)$/, name: DEPOSIT, ice: 'ซื้อน้ำแข็ง', save: /^บันทึก/, notReady: 'ยังบันทึกฝากธนาคารไม่ได้', count: /นับเงิน/, confirm: 'ยืนยันยอดที่นับ', costs: '− จ่ายออก 1 รายการ', cancel: /^ยกเลิกรายการ$|^ยกเลิก$/, doCancel: 'ยกเลิกรายการนี้' },
  lo: { manager: 'PIN ຜູ້ຈັດການ', payer: 'PIN ຂອງຄົນທີ່ຈ່າຍ', needManager: 'ໃສ່ PIN ຜູ້ຈັດການ 4 ຕົວ', wrong: 'PIN ບໍ່ຖືກຕ້ອງ', notManager: 'PIN ນີ້ບໍ່ແມ່ນຂອງຜູ້ຈັດການ', back: 'ກັບຄືນ', edit: 'ແກ້ຍອດ', out: 'ຈ່າຍອອກ', name: 'ຝາກທະນາຄານ / ເຈົ້າຂອງເກັບ', ice: 'ຊື້ນ້ຳກ້ອນ', save: /ບັນທຶກ/, notReady: 'ຍັງບັນທຶກການຝາກທະນາຄານບໍ່ໄດ້', count: /ນັບເງິນ/, costs: '− ຈ່າຍອອກ 1 ລາຍການ' },
  en: { manager: 'Manager PIN', payer: 'PIN of the person paying', needManager: 'Enter the 4-digit manager PIN', wrong: 'Wrong PIN', notManager: 'This PIN is not a manager', back: 'Back', edit: 'Change the amount', out: 'Pay out', name: 'Bank deposit / owner keeps', ice: 'Ice', save: /^Save/, notReady: 'Bank deposits cannot be saved yet', count: /Count the cash/i, costs: '− Paid out, 1 entries' },
}
const OPEN = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 1000000, carried_over: 1000000, opening_reason: null, counted_at: null, counted_by: null }
const phone = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` })

async function deposit(browser, look, lang) {
  const tag = `${look} ${lang}: deposit`, w = D[lang], { x, p, box, d, calls, pad } = await drawer(browser, look, lang, { ...OPEN })
  const fill = async (category, amount, pin = category === w.name ? MANAGER : '1111') => {
    await box.getByRole('button', { name: w.out, exact: true }).first().click()
    await pad(amount); await box.getByRole('button', { name: category, exact: true }).click()
    await box.getByRole('button', { name: /PIN/ }).first().click(); await pad(pin)
  }
  const save = () => box.getByRole('button', { name: w.save }).last().click()
  // the list is back: the amount just typed is also on the form, so waiting for it alone proves nothing
  const listed = () => box.getByRole('button', { name: w.count }).first().waitFor()
  const added = () => calls.filter(c => /_add$/.test(c.fn))

  // a staff PIN typed for another category is not taken for the manager's
  const edit = () => box.getByRole('button', { name: w.edit, exact: true }).click(), next = () => box.getByRole('button', { name: /PIN/ }).last().click(), choose = c => box.getByRole('button', { name: c, exact: true }).click()
  await box.getByRole('button', { name: w.out, exact: true }).first().click(); await pad('700000')
  await choose(w.ice); await next(); await pad('1111')
  await edit(); await choose(w.name); await next()
  const managerBox = box.getByRole('button', { name: look === 'classic' ? 'PIN' : w.manager, exact: true })
  check(`${tag}: asks for the PIN of a manager, and for no other`, await managerBox.count() === 1 && await box.getByText(w.manager, { exact: true }).count() === 1 && await box.getByText(w.payer, { exact: true }).count() === 0 && !(await managerBox.innerText()).includes('•'))
  await save(); await box.getByText(w.needManager).waitFor({ timeout: 5000 }).catch(() => {})
  check(`${tag}: without it nothing is sent`, !added().length && await box.getByText(w.needManager).count() === 1, JSON.stringify(calls))
  // the message moved the typing to the manager box: no tap on it is needed
  await pad('1111'); await save(); await box.getByText(w.notManager).waitFor({ timeout: 5000 }).catch(() => {})
  check(`${tag}: a staff PIN is refused and a manager asked for, the entry stays to try again`, added().length === 1 && !d.moves.length && await box.getByText(w.notManager).count() === 1 && await box.getByText('700,000').count() > 0, JSON.stringify(calls))
  await pad('9999'); await save(); await box.getByText(w.wrong, { exact: true }).waitFor({ timeout: 5000 }).catch(() => {})
  check(`${tag}: a PIN of nobody is called wrong`, added().length === 2 && !d.moves.length && await box.getByText(w.wrong, { exact: true }).count() === 1)
  await pad(MANAGER); await edit(); await choose(w.ice); await next()
  check(`${tag}: another category asks for the payer again, the manager PIN is gone`, await box.getByText(w.payer, { exact: true }).count() === 1 && await box.getByText(w.manager, { exact: true }).count() === 0)
  await edit(); await choose(w.name); await next()
  check(`${tag}: ... also after coming back to the deposit`, !(await managerBox.innerText()).includes('•'))
  await phone(p, `manager-pin-${look}-${lang}`)
  await box.getByRole('button', { name: w.back }).last().click(); calls.length = 0

  d.without139 = true
  await fill(w.name, '700000'); await save()
  await box.getByText(w.notReady).waitFor()
  await phone(p, `not-installed-${look}-${lang}`)
  check(`${tag}: without 139 it says so and saves nothing, also not as an ordinary paid-out`, !d.moves.length && added().length === 1 && added()[0].fn === 'cash_deposit_add', JSON.stringify(calls))

  d.without139 = false
  await phone(p, `choose-${look}-${lang}`)
  await save(); await listed(); await box.getByText(w.name).first().waitFor()
  check(`${tag}: saved through its own function, listed by name`, added().length === 2 && added()[1].fn === 'cash_deposit_add' && added()[1].args.p_amount === 700000 && !('p_category' in added()[1].args), JSON.stringify(calls))
  await fill(w.ice, '30000'); await save(); await listed()
  check(`${tag}: another paid-out goes the usual way`, added()[2]?.fn === 'cash_movement_add' && added()[2].args.p_category === 'ซื้อน้ำแข็ง', JSON.stringify(calls))
  await box.getByText(w.name).first().scrollIntoViewIfNeeded()
  await phone(p, `list-${look}-${lang}`)

  if (lang === 'th') {
    await fill(w.name, '5000'); await save(); await listed()
    await box.getByText('5,000').first().waitFor() // the list is read again after the form closes
    await box.getByRole('button', { name: w.cancel }).last().click()
    await box.getByText(w.name).waitFor()
    await box.locator('input:not([type=password]), textarea').first().fill('ใส่ยอดผิด')
    await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('2222')
    await box.getByRole('button', { name: w.doCancel }).click()
    await listed()
    check(`${tag}: voiding it works`, calls.at(-1).fn === 'cash_movement_void' && d.moves.map(m => m.amount).join() === '700000,30000', JSON.stringify(d.moves))
  }

  await box.getByRole('button', { name: w.count }).first().click()
  await pad('298000'); await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('1111')
  await box.locator('button', { hasText: { th: 'ยืนยันยอดที่นับ', lo: 'ຢືນຢັນຍອດທີ່ນັບ', en: 'Confirm the count' }[lang] }).last().click()
  await box.getByText(w.costs).waitFor()
  const lines = await box.innerText()
  await box.getByText(w.costs).scrollIntoViewIfNeeded()
  await phone(p, `close-${look}-${lang}`)
  check(`${tag}: at shift close it has its own line and is not in the paid-out costs`, lines.includes(`− ${w.name}`) && /700,000/.test(lines) && lines.includes('30,000') && !lines.includes('730,000') && !x.errors.length, lines)
  await x.context.close()
}

async function report(browser) {
  const move = (amount, category, voided = false) => ({ kind: 'paid_out', amount, category, note: null, voided })
  const row = { id: 's1', opened_at: '2026-01-02T01:00:00Z', counted_at: '2026-01-02T09:00:00Z', closed_at: '2026-01-02T09:05:00Z', counted_by: 'Noi', checked_by: 'Boss', no_checker: false, opening_cash: 1000000, carried_over: 1000000, opening_reason: null, cash_sales: 28000, paid_out: 730000, paid_in: 0, expected: 298000, counted: 298000, difference: 0, diff_reason: null, recounts: 0, movements: [move(700000, DEPOSIT), move(30000, 'ซื้อน้ำแข็ง'), move(5000, DEPOSIT, true)] }
  for (const [name, size] of [['390', { width: 390, height: 844 }], ['1366', { width: 1366, height: 768 }]]) {
    const x = await openContext(browser, { size, signedIn: { id: 'aaaaaaaa-0000-4000-8000-00000000000a', email: 'owner@local.test' }, intercept: u => {
      if (!u.pathname.startsWith('/rest/v1/')) return null
      const t = u.pathname.slice('/rest/v1/'.length)
      // the back office opens on the overview before it moves to the tab: that page needs answers of the right shape
      const sum = { net: 0, gross: 0, discount: 0, bills: 0, items: 0, profit: 0, items_without_cost: 0, net_with_cost: 0 }
      const answers = {
        'rpc/cash_session_report': [row], 'rpc/real_shop_role_in': true, shop_users: [{ shop_id: 'aaaaaaaa-0000-4000-8000-000000000001', role: 'owner' }], 'rpc/get_current_cash_balance': 0,
        'rpc/sales_summary': { ...sum, days: [], menus: [] }, 'rpc/get_queue_performance': { peak_hour: null, orders_per_hour: 0 }, 'rpc/get_stock_value': { total_value: 0, low_count: 0, top_used: [] },
      }
      return { status: 200, body: answers[t] ?? [] }
    } })
    // the finance tab asks only how many capital rows there are, which the answer says in a header
    await x.context.route(u => u.pathname === '/rest/v1/initial_capital', route => route.request().method() === 'OPTIONS' ? route.fallback()
      : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'content-range': '0-0/1' }, contentType: 'application/json', body: '[]' }))
    await x.page.goto(`${APP}/cafe?tab=finance`)
    await x.page.getByText('▸ Noi').click({ timeout: 20000 })
    const all = x.page.getByText(/ควรมี .*นับได้/).locator('xpath=ancestor::td')
    const text = await all.innerText()
    await all.scrollIntoViewIfNeeded()
    await phone(x.page, `finance-${name}`)
    check(`finance ${name}: the shift shows the deposit apart from the paid-out costs, by name`, /จ่ายออก [^·]*30,000/.test(text) && new RegExp(`${DEPOSIT} [^·]*700,000`).test(text) && !text.includes('730,000') && !x.errors.length, text)
    await x.context.close()
  }
}

// Escape and the Back button close the drawer window as its close button does: not while it is saving
async function closingKeys(browser, look) {
  const { x, p, box, d, pad } = await drawer(browser, look, 'th', null)
  const reopen = async () => { if (look === 'new') await p.getByRole('button', { name: MORE.th }).click(); await p.getByRole('button', { name: W.th.shift }).first().click(); await box.getByText('500,000').first().waitFor() }
  const gone = () => box.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false)
  await box.getByText('500,000').first().waitFor()
  await p.keyboard.press('Escape')
  check(`${look}: Escape closes the drawer window`, await gone())
  if (!await box.count()) await reopen()
  await p.evaluate(() => history.back())
  check(`${look}: Back closes the drawer window and stays on the till`, await gone() && new URL(p.url()).pathname === '/pos', p.url())
  if (!await box.count()) await reopen()
  await box.getByRole('button', { name: /PIN/ }).last().click(); await pad('1111')
  d.saveWait = 2500
  await box.getByRole('button', { name: 'เริ่มกะ' }).click(); await p.waitForTimeout(400); await p.keyboard.press('Escape'); await p.waitForTimeout(300)
  check(`${look}: Escape does nothing while the drawer is saving`, await box.isVisible())
  await x.context.close()
}

// the shift was changed on another device: what was typed for the old one is gone, and no PIN stays behind
async function changedElsewhere(browser, look) {
  const open = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 500000, carried_over: 500000, opening_reason: null, counted_at: null, counted_by: null }
  const a = await counting(browser, look)
  a.d.elsewhere = { message: 'NO_OPEN_SESSION', session: null, result: null }
  await a.confirm.click()
  await a.box.getByText(/ยังไม่ได้เปิดกะ หรือกะนี้นับเงินไปแล้ว/).waitFor(); await a.box.getByText('500,000').first().waitFor()
  await shot(a.p, `shift-closed-elsewhere-${look}`)
  const start = a.box.getByRole('button', { name: /^(ต่อไป|เริ่มกะ)/ }).last()
  const amountFirst = await a.box.getByRole('button', { name: /^เริ่มกะ/ }).count() === 0
  await start.click(); await a.p.waitForTimeout(500)
  check(`${look}: closed elsewhere: back to the amount, and one tap opens no shift`, amountFirst && !a.calls.some(c => c.fn === 'cash_session_open'), JSON.stringify(a.calls))
  await a.x.context.close()

  const b = await counting(browser, look)
  b.d.elsewhere = { message: 'ALREADY_COUNTED', session: { ...open, status: 'counted', counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' }, result: { counted: 528000, expected: 528000, difference: 0, cash_before_open: 0, cash_sales: 28000, paid_out: 0, paid_in: 0, recounts: 0 } }
  await b.confirm.click()
  await b.box.getByText(/กะนี้นับเงินไปแล้ว ถ้านับผิด/).waitFor()
  const alone = b.box.getByRole('button', { name: /อยู่คนเดียว/ })
  const counted = await alone.waitFor({ timeout: 4000 }).then(() => true, () => false)
  if (counted) { await alone.click(); await b.p.waitForTimeout(500) }
  check(`${look}: counted elsewhere: the count is shown and closing asks for the PIN again`, counted && !b.calls.some(c => c.fn === 'cash_session_close'), JSON.stringify(b.calls))
  await b.x.context.close()
}

const browser = await launch()
const run = (name, job) => job().catch(e => check(name, false, String(e).slice(0, 500)))
for (const [look, lang] of [['new', 'th'], ['classic', 'th'], ['new', 'lo'], ['new', 'en']]) await run(`${look} ${lang}: opening`, () => opening(browser, look, lang))
for (const look of ['new', 'classic']) await run(`${look}: slow answer and old reason`, () => traps(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with a waiting bill`, () => waitingBill(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with a refused bill`, () => refusedBill(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with unreadable storage`, () => unreadableQueue(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: drawer keys`, () => closingKeys(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: shift changed elsewhere`, () => changedElsewhere(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: closing`, () => closing(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: lost answer`, () => lostAnswer(browser, look))
for (const look of ['new', 'classic']) await run(`${look} th: deposit`, () => deposit(browser, look, 'th'))
// the classic look is Thai only
for (const lang of ['lo', 'en']) await run(`new ${lang}: deposit`, () => deposit(browser, 'new', lang))
if (process.env.HIDDEN) await run('finance shift report', () => report(browser))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
