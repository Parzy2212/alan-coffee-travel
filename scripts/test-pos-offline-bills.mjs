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
async function refused(browser, look, size) {
  const { x, p, box, remove, send } = await stuck(browser, look, size, { ...BILL, attempts: 1, rejected: 'PRICE_CHANGED' })
  let t = await box.innerText()
  await shot(p, `stuck-refused-${look}-${size.width}`)
  check(`${look} ${size.width}: a refused bill: sell it again, then remove it`, t.includes(AGAIN) && !t.includes(WAIT) && t.includes('ราคาเมนูเปลี่ยนหลังขาย') && await remove.count() === 1, t)
  await send()
  for (let i = 0; i < 40 && !(await queue(p))[0]?.lastAttempt; i++) await p.waitForTimeout(250)
  await p.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed'))); await p.waitForTimeout(300)
  const [row] = await queue(p); t = await box.innerText()
  check(`${look} ${size.width}: sent again without an answer: still known as refused, can still be removed`, !row.rejected && row.lastAttempt > 0 && t.includes(AGAIN) && await remove.count() === 1, JSON.stringify(row) + t)
  await answer(x, 'verify_employee_pin', 200, [{ name: 'Manager', role: 'manager' }])
  await remove.click(); await box.getByLabel('PIN ผู้จัดการ').fill('1234'); await box.getByRole('button', { name: 'ลบบิลค้างนี้', exact: true }).click()
  await box.waitFor({ state: 'detached' })
  check(`${look} ${size.width}: a manager removes it, and a note of it stays`, (await queue(p)).length === 0 && await p.evaluate(() => JSON.parse(localStorage.getItem('alan_removed_offline_bills')).length) === 1)
  await x.context.close()
}
async function said(browser, look, name, body, status, expect, removable) {
  const { x, p, box, remove, send } = await stuck(browser, look, PC, BILL, async x => { await answer(x, 'checkout_order', status, body); x.state.down = false })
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
  x.state.down = true; await x.context.setOffline(false); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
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
    [`${look}: a server that can never take it`, () => said(browser, look, 'a server that can never take it', { code: 'PGRST202', message: 'Could not find the function public.checkout_order' }, 404, /ระบบไม่ยอมบันทึกบิลนี้/, true)],
    [`${look}: disk full`, () => diskFull(browser, look)], [`${look}: offline sale`, () => offlineSale(browser, look)])
}
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) await j[1]().catch(e => check(j[0], false, String(e).slice(0, 400))) }))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
