// Bills sold without internet: "saved" is said only when the bill is on the disk, and staff are told to sell a bill again
// only when the server surely does not have it (selling one again that did arrive counts the money twice).
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-offline-bills.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const PHONE = { width: 390, height: 844 }, PC = { width: 1366, height: 768 }
const WAIT = 'อย่าขายบิลนี้ใหม่', AGAIN = 'ขายบิลนี้ใหม่ในหน้าขาย'
const BILL = { id: 'aaaaaaaa-0000-4000-8000-0000000000b1', createdAt: Date.now(), attempts: 10, lastAttempt: null, payload: { fn: 'checkout_order', args: { p_cart: [{ recipe_id: RECIPES[2].id, qty: 1, customization: null }], p_expected_total: 28000, p_payment_method: 'cash', p_amount_received: 28000, p_discount_lak: 0, p_queue_number: 901 }, summary: { items: [{ name: 'Croissant', qty: 1, price: 28000 }], received: 28000 } } }

const queue = (p, bill) => p.evaluate(bill => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('pending-orders', 'readwrite'), store = tx.objectStore('pending-orders')
    if (bill) store.put(bill)
    const rows = store.getAll()
    tx.oncomplete = () => { open.result.close(); done(rows.result) }
  }
}), bill)
// Makes the waiting bill look tried ten times, in one step: the POS may be sending it right now, and writing back
// a row read earlier would wipe the mark of that send.
const stall = p => p.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('pending-orders', 'readwrite'), all = tx.objectStore('pending-orders').getAll()
    all.onsuccess = () => { for (const row of all.result) if (row.attempts < 10) tx.objectStore('pending-orders').put({ ...row, attempts: 10, lastAttempt: null }) }
    tx.onerror = () => fail(tx.error)
    tx.oncomplete = () => { open.result.close(); done() }
  }
}))
const answer = (x, fn, status, body) => x.context.route(u => u.pathname === `/rest/v1/rpc/${fn}`, r => r.request().method() === 'OPTIONS' ? r.fallback()
  : r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) }))

async function stuck(browser, look, size, row, setup) {
  const x = await openPos(browser, APP, { look, size }), p = x.page
  x.state.down = true
  await setup?.(x)
  await queue(p, row)
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed')))
  await p.getByRole('button', { name: /มีบิล 1 ใบยังไม่เข้าระบบ/ }).click()
  const box = p.getByRole('dialog').filter({ hasText: 'บิลที่ยังไม่เข้าระบบ' })
  await box.getByRole('button', { name: 'ส่งอีกครั้ง' }).waitFor()
  return { x, p, box, remove: box.getByRole('button', { name: /ลบบิลค้างนี้/ }), send: () => box.getByRole('button', { name: 'ส่งอีกครั้ง' }).click() }
}
async function shot(p, name) { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }) }

async function noAnswer(browser, look, size) {
  const { x, p, box, remove } = await stuck(browser, look, size, BILL), t = await box.innerText()
  await shot(p, `stuck-no-answer-${look}-${size.width}`)
  check(`${look} ${size.width}: a bill without an answer: "do not sell it again", no remove button`, t.includes(WAIT) && !t.includes(AGAIN) && await remove.count() === 0, t)
  check(`${look} ${size.width}: nothing sticks out sideways`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await x.context.close()
}
// the row once it has been sent for the nth time
async function sentTimes(p, n) {
  for (let i = 0; i < 80 && !((await queue(p))[0]?.attempts >= n); i++) await p.waitForTimeout(250)
  await p.waitForTimeout(300)
  return (await queue(p))[0]
}
const onlyWait = async (box, remove) => { const t = await box.innerText(); return [t.includes(WAIT) && !t.includes(AGAIN) && await remove.count() === 0, t] }
const offered = async (box, remove) => { const t = await box.innerText(); return [t.includes(AGAIN) && !t.includes(WAIT) && await remove.count() === 1, t] }
const NO_FUNCTION = [404, { code: 'PGRST202', message: 'Could not find the function public.checkout_order' }]
const REFUSED = { ...BILL, attempts: 1, rejected: 'PRICE_CHANGED', refused: 'PRICE_CHANGED', unsure: false }
const manager = x => answer(x, 'verify_employee_pin', 200, [{ name: 'Manager', role: 'manager' }])
const removeByManager = async (box, remove) => { await remove.click(); await box.getByLabel('PIN ผู้จัดการ').fill('1234'); await box.getByRole('button', { name: 'ลบบิลค้างนี้', exact: true }).click() }
async function asked(x, p) { for (let i = 0; i < 80 && !x.state.rpc.some(r => r.fn === 'checkout_order'); i++) await p.waitForTimeout(250) }

async function refused(browser, look, size) {
  const { x, p, box, remove, send } = await stuck(browser, look, size, REFUSED), tag = `${look} ${size.width}`
  let [ok, t] = await offered(box, remove)
  await shot(p, `stuck-refused-${look}-${size.width}`)
  check(`${tag}: a refused bill: sell it again, then remove it`, ok && t.includes('ราคาเมนูเปลี่ยนหลังขาย'), t)
  await send(); let row = await sentTimes(p, 11);
  [ok, t] = await onlyWait(box, remove)
  check(`${tag}: sent again without an answer: "do not sell it again", no remove button`, ok && row.lastError === '', JSON.stringify(row) + t)
  await send(); row = await sentTimes(p, 12);
  [ok, t] = await onlyWait(box, remove)
  check(`${tag}: no answer twice in a row: still "do not sell it again"`, ok, JSON.stringify(row) + t)
  x.state.down = false
  await answer(x, 'checkout_order', ...NO_FUNCTION); await send(); row = await sentTimes(p, 13);
  [ok, t] = await onlyWait(box, remove)
  check(`${tag}: then "no such function": proves nothing about the sends without an answer`, ok, JSON.stringify(row) + t)
  await answer(x, 'checkout_order', 400, { code: 'P0001', message: 'PRICE_CHANGED' }); await send(); row = await sentTimes(p, 14);
  [ok, t] = await offered(box, remove)
  check(`${tag}: then the server refuses it: it can be sold again`, ok, JSON.stringify(row) + t)
  // the note is the only copy left, so it must be there before the bill is deleted: the app can be closed in between
  await p.evaluate(() => {
    const del = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.delete = function (...a) {
      if (this.name === 'pending-orders') window.notedAtDelete = JSON.parse(localStorage.getItem('alan_removed_offline_bills') ?? '[]').length
      return del.apply(this, a)
    }
  })
  await manager(x); await removeByManager(box, remove)
  await box.waitFor({ state: 'detached' })
  check(`${tag}: the note is written before the bill is deleted`, await p.evaluate(() => window.notedAtDelete) === 1, String(await p.evaluate(() => window.notedAtDelete)))
  check(`${tag}: a manager removes it, and a note of it stays`, (await queue(p)).length === 0 && await p.evaluate(() => JSON.parse(localStorage.getItem('alan_removed_offline_bills')).length) === 1)
  await x.context.close()
}
async function onItsWay(browser, look) {
  const { x, p, box, remove, send } = await stuck(browser, look, PC, { ...REFUSED, rejected: 'DISCOUNT_NEEDS_PIN', refused: 'DISCOUNT_NEEDS_PIN' })
  x.state.down = false; x.state.hang.checkout_order = true
  await send(); await asked(x, p); await p.waitForTimeout(300)
  const [ok, t] = await onlyWait(box, remove)
  await shot(p, `stuck-on-its-way-${look}`)
  check(`${look}: while a resend is on its way: "do not sell it again", nothing says to sell it`, ok && !t.includes('ต้องขายใหม่'), t)
  await x.context.close()
}
// the list is open with its remove button and the PIN typed; another sender takes the bill meanwhile
async function changedUnderneath(browser, look) {
  const { x, p, box, remove } = await stuck(browser, look, PC, REFUSED)
  await manager(x); await remove.click(); await box.getByLabel('PIN ผู้จัดการ').fill('1234')
  const { rejected: _gone, ...sending } = REFUSED
  await queue(p, { ...sending, attempts: 10, unsure: true })
  await box.getByRole('button', { name: 'ลบบิลค้างนี้', exact: true }).click(); await p.waitForTimeout(1500)
  check(`${look}: a list opened before the resend cannot remove the bill`, (await queue(p)).length === 1 && await box.isVisible() && (await box.innerText()).includes(WAIT), JSON.stringify(await queue(p)))
  check(`${look}: and no note says it was removed`, await p.evaluate(() => JSON.parse(localStorage.getItem('alan_removed_offline_bills') ?? '[]').length) === 0)
  await x.context.close()
}
async function openList(p) {
  await p.getByRole('button', { name: /มีบิล 1 ใบยังไม่เข้าระบบ/ }).click()
  const box = p.getByRole('dialog').filter({ hasText: 'บิลที่ยังไม่เข้าระบบ' })
  await box.getByRole('button', { name: 'ส่งอีกครั้ง' }).waitFor()
  return { box, remove: box.getByRole('button', { name: /ลบบิลค้างนี้/ }) }
}
// after a reload the server says "no such function": does the list still warn?
async function thenNoFunction(x, p) {
  x.state.hang.checkout_order = false
  await answer(x, 'checkout_order', ...NO_FUNCTION); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
  await stall(p)
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed')))
  const { box, remove } = await openList(p)
  await box.getByText(/ระบบไม่ยอมบันทึกบิลนี้/).waitFor({ timeout: 25000 })
  return onlyWait(box, remove)
}
async function reloadedMidResend(browser, look) {
  const { x, p, send } = await stuck(browser, look, PC, REFUSED)
  x.state.down = false; x.state.hang.checkout_order = true
  await send(); await asked(x, p)
  const [ok, t] = await thenNoFunction(x, p)
  check(`${look}: the page reloaded during a resend: still "do not sell it again"`, ok, t)
  await x.context.close()
}
async function lostAtPayment(browser, look) {
  const x = await openPos(browser, APP, { look, size: PC }), p = x.page
  await answer(x, 'checkout_order', 503, { message: 'down' }); await pay(p, look)
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 0)
  const [ok, t] = await thenNoFunction(x, p)
  check(`${look}: the answer to the payment got lost, then a reload: "do not sell it again"`, ok, t)
  await x.context.close()
}
async function cutAtPayment(browser, look) {
  const x = await openPos(browser, APP, { look, size: PC }), p = x.page
  x.state.hang.checkout_order = true; await pay(p, look); await asked(x, p)
  await p.reload(); await p.getByRole('alertdialog').or(p.getByRole('dialog')).first().waitFor()
  const [ok, t] = await thenNoFunction(x, p)
  check(`${look}: the page reloaded before the payment was answered: "do not sell it again"`, ok, t)
  await x.context.close()
}
async function soldWithoutNet(browser, look) {
  const x = await openPos(browser, APP, { look, size: PC }), p = x.page
  await x.context.setOffline(true); await pay(p, look)
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 0)
  await answer(x, 'checkout_order', ...NO_FUNCTION); await x.context.setOffline(false)
  await stall(p)
  await p.evaluate(() => { window.dispatchEvent(new Event('alan:queue-changed')); window.dispatchEvent(new Event('alan:replay-offline-queue')) })
  const { box, remove } = await openList(p)
  await box.getByText(/ระบบไม่ยอมบันทึกบิลนี้/).waitFor({ timeout: 25000 })
  const [ok, t] = await offered(box, remove)
  check(`${look}: sold without internet, never sent before: "no such function" lets it be sold again`, ok, t)
  await x.context.close()
}
// one tab sends and hangs, the other tab takes over and opens the list
async function otherTab(browser, look) {
  const { x, p, send } = await stuck(browser, look, PC, REFUSED)
  x.state.down = false; x.state.hang.checkout_order = true
  await send(); await asked(x, p)
  const q = await x.context.newPage(); q.setDefaultTimeout(20000)
  await q.goto(`${APP}/pos`, { timeout: 30000 }); await q.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }).click(); await q.getByText('ครัวซองต์').first().waitFor()
  const { box, remove } = await openList(q), [ok, t] = await onlyWait(box, remove)
  check(`${look}: sent in one tab, listed in another: "do not sell it again"`, ok, t)
  await x.context.close()
}
// Two sends of one bill overlap: one tab hangs on its send, the other takes over and sends it too. The test answers them.
const REFUSE = r => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'PRICE_CHANGED' }) })
const NO_SUCH = r => r.fulfill({ status: NO_FUNCTION[0], headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(NO_FUNCTION[1]) })
const STORED = r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ queue_number: 901, change_lak: 0, discount_lak: 0 }) })
const LOST = r => r.abort()
const CASES = [
  { name: 'the first send is refused after the second left, the second gets no answer', answers: [[0, REFUSE], [1, LOST]], then: STORED },
  { name: 'the second send gets no answer, then the first ends with "no such function"', answers: [[1, LOST], [0, NO_SUCH]], then: REFUSE },
  { name: 'the second send is refused, then the first gets no answer', answers: [[1, REFUSE], [0, LOST]], then: STORED },
]
async function overlap(browser, look, c) {
  const sends = [], tag = `${look}: ${c.name}`
  const { x, p } = await stuck(browser, look, PC, { ...BILL, unsure: false }, async x => {
    await x.context.route(u => u.pathname === '/rest/v1/rpc/checkout_order', r => r.request().method() === 'OPTIONS' ? r.fallback() : void sends.push(r))
    x.state.down = false
  })
  const sent = async (page, n, ms) => { for (let i = 0; i < ms / 250 && sends.length < n; i++) await page.waitForTimeout(250); return sends.length >= n }
  await p.evaluate(() => window.dispatchEvent(new Event('alan:replay-offline-queue')))
  await sent(p, 1, 8000)
  const q = await x.context.newPage(); q.setDefaultTimeout(20000)
  await q.goto(`${APP}/pos`, { timeout: 30000 }); await q.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }).click(); await q.getByText('ครัวซองต์').first().waitFor()
  if (!await sent(q, 2, 8000)) throw new Error('the second tab did not send')
  for (const [n, answer] of c.answers) { await answer(sends[n]); await q.waitForTimeout(700) }
  const { box, remove } = await openList(q), [ok, t] = await onlyWait(box, remove)
  check(`${tag}: "do not sell it again"`, ok, JSON.stringify(await queue(q)) + t)
  const again = await sent(q, 3, 70000)
  check(`${tag}: the bill is then sent again by itself`, again, JSON.stringify(await queue(q)))
  if (again) {
    await c.then(sends[2]); await q.waitForTimeout(1500)
    const rows = await queue(q)
    if (c.then === STORED) check(`${tag}: it is in the system and leaves the list`, rows.length === 0, JSON.stringify(rows))
    else { const [sure, text] = await offered(box, remove); check(`${tag}: then refused: settled, it can be sold again`, sure && rows[0].unsure === false, JSON.stringify(rows) + text) }
  }
  await x.context.close()
}
// the queue window of the new look, where bills waiting on this device are listed
async function waitingList(browser, size, lang) {
  const x = await openPos(browser, APP, { look: 'new', size, lang }), p = x.page
  x.state.down = true
  const words = { th: ['คิว', 'ขายแล้ว ยังอยู่แค่ในเครื่องนี้', 'ต้องให้คนจัดการ', 'ราคาเมนูเปลี่ยนหลังขาย', 'เน็ตกลับแล้วส่งเอง'],
    lo: ['ຄິວ', 'ຂາຍແລ້ວ ຍັງຢູ່ແຕ່ໃນເຄື່ອງນີ້', 'ຕ້ອງໃຫ້ຄົນຈັດການ', 'ລາຄາເມນູປ່ຽນຫຼັງຂາຍ', 'ເນັດກັບມາແລ້ວສົ່ງເອງ'] }[lang]
  const [queueWord, title, needs, why, byItself] = words
  await queue(p, REFUSED)
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed')))
  await p.locator('header button', { hasText: queueWord }).first().click()
  const list = p.getByRole('region', { name: title }); await list.waitFor()
  let t = await list.innerText()
  await shot(p, `waiting-refused-${lang}-${size.width}`)
  check(`new ${lang} ${size.width}: queue window, a refused bill: says it needs someone and why, not that it sends itself`, t.includes(needs) && t.includes(why) && !t.includes(byItself), t)
  await queue(p, { ...BILL, id: BILL.id.replace('b1', 'b2'), attempts: 0 })
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed'))); await p.waitForTimeout(500)
  t = await list.innerText()
  await shot(p, `waiting-mixed-${lang}-${size.width}`)
  check(`new ${lang} ${size.width}: queue window, with a bill that does send itself: the note is back`, t.includes(needs) && t.includes(byItself), t)
  await x.context.close()
}
async function said(browser, look, name, body, status, expect, removable, bill = BILL) {
  const { x, p, box, remove, send } = await stuck(browser, look, PC, bill, async x => { await answer(x, 'checkout_order', status, body); x.state.down = false })
  await send(); await box.getByText(expect).first().waitFor()
  await shot(p, `stuck-${name.replace(/ /g, '-')}-${look}`)
  const t = await box.innerText()
  check(`${look}: ${name}`, (await remove.count() === 1) === removable && t.includes(WAIT) !== removable && t.includes(AGAIN) === removable, t)
  await x.context.close()
}

async function pay(p, look) {
  await p.getByText('ครัวซองต์').first().click(); await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 1)
  await (look === 'new' ? p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }) : p.locator('button', { hasText: /^ชำระเงิน/ })).click()
  await p.getByRole('button', { name: /^พอดี/ }).first().click(); await p.keyboard.press('Enter')
}
const cart = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length)
async function diskFull(browser, look) {
  // the request succeeds and then the whole write is undone, as a browser does when the disk is full
  const init = () => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...a) {
      const r = put.apply(this, a)
      if (this.name === 'pending-orders') r.addEventListener('success', () => this.transaction.abort())
      return r
    }
  }
  const x = await openPos(browser, APP, { look, size: PC, init }), p = x.page
  await x.context.setOffline(true); await pay(p, look)
  await p.getByText(/ห้ามรับเงิน/).waitFor()
  await shot(p, `disk-full-${look}`)
  check(`${look}: a bill that was not stored: "do not take money", the bill stays on the screen`, await cart(p) === 1)
  await x.context.close()
}
async function offlineSale(browser, look) {
  const x = await openPos(browser, APP, { look, size: PC }), p = x.page
  await x.context.setOffline(true); await pay(p, look)
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 0)
  check(`${look}: sold without internet: one bill on the device`, (await queue(p)).length === 1)
  // without the system the saved menu comes after about 7.5 s (the database client tries again for 7 s first)
  x.state.down = true; await x.context.setOffline(false); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 25000 })
  check(`${look}: still there after a reload`, (await queue(p)).length === 1)
  x.state.down = false
  for (let i = 0; i < 80 && (await queue(p)).length; i++) await p.waitForTimeout(500)
  check(`${look}: sent once when the internet is back`, (await queue(p)).length === 0 && x.state.orders.length === 1, JSON.stringify(x.state.orders.length))
  await x.context.close()
}

const browser = await launch(), jobs = []
for (const look of ['new', 'classic']) {
  for (const size of [PHONE, PC]) jobs.push([`${look} ${size.width}: no answer`, () => noAnswer(browser, look, size)], [`${look} ${size.width}: refused`, () => refused(browser, look, size)])
  jobs.push([`${look}: signed out`, () => said(browser, look, 'signed out', { code: '42501', message: 'NOT_SHOP_STAFF: sign in on this device with an account of this shop' }, 403, /เครื่องนี้หลุดจากระบบ/, false)],
    [`${look}: a server that can never take it`, () => said(browser, look, 'a server that can never take it', NO_FUNCTION[1], 404, /ระบบไม่ยอมบันทึกบิลนี้/, true, { ...BILL, unsure: false })],
    [`${look}: it can never take it, but sends had no answer`, () => said(browser, look, 'it can never take it, but ten sends of an older version had no answer', NO_FUNCTION[1], 404, /ระบบไม่ยอมบันทึกบิลนี้/, false)],
    ...[onItsWay, changedUnderneath, reloadedMidResend, lostAtPayment, cutAtPayment, soldWithoutNet, otherTab].map(f => [`${look}: ${f.name}`, () => f(browser, look)]),
    [`${look}: disk full`, () => diskFull(browser, look)], [`${look}: offline sale`, () => offlineSale(browser, look)])
}
for (const size of [PHONE, PC]) for (const lang of ['th', 'lo']) jobs.push([`new ${lang} ${size.width}: waiting list`, () => waitingList(browser, size, lang)])
for (const look of ['new', 'classic']) for (const c of CASES) jobs.push([`${look}: ${c.name}`, () => overlap(browser, look, c)])
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) await j[1]().catch(e => check(j[0], false, String(e).slice(0, 400))) }))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
