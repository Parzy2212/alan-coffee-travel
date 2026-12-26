// Opening a shift while another device sells: the database refuses the old amount, and the screen asks for a new count and
// the PIN again, so nobody opens with an amount they did not count. Closing with a difference still asks for a reason.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-drawer-open.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const COUNTED = { counted_at: '2026-01-01T10:00:00Z', counted_by: 'Noi' }
const W = {
  th: { shift: 'เปิด/ปิดกะ', pin: 'PIN ของคุณ', start: 'เริ่มกะ', again: 'มีบิลเงินสดเข้ามาใหม่ ยอดเปลี่ยนแล้ว นับเงินในลิ้นชักอีกครั้ง', pin4: 'ใส่ PIN 4 หลัก' },
  lo: { shift: 'ເປີດ/ປິດກະ', again: 'ມີບິນເງິນສົດເຂົ້າມາໃໝ່ ຍອດປ່ຽນແລ້ວ ນັບເງິນໃນລິ້ນຊັກອີກຄັ້ງ', pin4: 'ໃສ່ PIN 4 ຕົວ' },
  en: { shift: 'Open/close shift', again: 'A new cash sale came in and the amount changed. Count the drawer again', pin4: 'Enter the 4-digit PIN' },
}

// answers the drawer functions the way migrations 059 and 120 do
async function drawer(browser, look, lang, session) {
  const x = await openPos(browser, APP, { look, lang }), calls = [], d = { cash: 500000, wait: 0, moves: [], session, result: session ? { counted: 140000, expected: 150000, difference: -10000, cash_before_open: 99999, cash_sales: 85000, paid_out: 0, paid_in: 0, recounts: 0 } : null }
  await x.context.route(u => u.pathname.startsWith('/rest/v1/rpc/cash_'), async route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    const fn = new URL(route.request().url()).pathname.split('/').pop(), args = route.request().postDataJSON()
    const answer = (body, status = 200) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
    const refuse = message => answer({ code: '22023', message }, 400)
    if (fn === 'cash_session_state') { await new Promise(ok => setTimeout(ok, d.wait)); return answer({ session: d.session, carried_over: d.cash, cash_since_count: d.cash - 500000, carried_from: COUNTED, movements: d.moves, sales: { bills: 1, void_bills: 0, by_method: { cash: { bills: 1 } }, total: 50000 }, result: d.result }) }
    calls.push({ fn, args })
    if (fn === 'cash_session_open') {
      if (args.p_opening_cash !== d.cash && !args.p_reason) return refuse('REASON_REQUIRED')
      d.session = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: args.p_opening_cash, carried_over: d.cash, opening_reason: args.p_reason, counted_at: null, counted_by: null }
      return answer({ ok: true })
    }
    if (fn === 'cash_session_count') {
      d.session = { ...d.session, status: 'counted', counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' }
      d.result = { counted: args.p_counted, expected: args.p_counted, difference: 0, cash_before_open: 0, cash_sales: 28000, paid_out: 0, paid_in: 0, recounts: 0 }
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
  await start.click(); await box.getByText(w.pin4).first().waitFor()
  check(`${tag}: refused, new amount and message shown; a second tap opens nothing because the PIN is empty`, calls.length === 1 && !d.session, JSON.stringify(calls))
  await pinBox.click(); await pad('1111'); await start.click()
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
  const { x, p, box, calls, pad } = await drawer(browser, look, 'th', { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 500000, carried_over: 500000, opening_reason: null, counted_at: null, counted_by: null })
  await box.getByRole('button', { name: /นับเงิน/ }).first().click()
  await pad('528000'); await box.getByRole('button', { name: /PIN/ }).first().click(); await pad('1111')
  const confirm = box.getByRole('button', { name: 'ยืนยันยอดที่นับ' }), counted = () => calls.filter(c => c.fn === 'cash_session_count')
  return { x, p, box, calls, confirm, counted, done: () => confirm.waitFor({ state: 'detached' }) }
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

const browser = await launch()
const run = (name, job) => job().catch(e => check(name, false, String(e).slice(0, 500)))
for (const [look, lang] of [['new', 'th'], ['classic', 'th'], ['new', 'lo'], ['new', 'en']]) await run(`${look} ${lang}: opening`, () => opening(browser, look, lang))
for (const look of ['new', 'classic']) await run(`${look}: slow answer and old reason`, () => traps(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with a waiting bill`, () => waitingBill(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with a refused bill`, () => refusedBill(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: count with unreadable storage`, () => unreadableQueue(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: closing`, () => closing(browser, look))
for (const look of ['new', 'classic']) await run(`${look}: lost answer`, () => lostAnswer(browser, look))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
