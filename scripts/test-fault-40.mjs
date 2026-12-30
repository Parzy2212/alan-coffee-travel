// Opening a shift waits for the bills still on this device: the server refuses every bill sold before an open shift, and one
// that is then sold again makes the drawer look short. When they are in, the new amount is offered and counted again.
// No database: the drawer and the refusal are played here the way migrations 059, 071 and 120 do it.
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999:  node scripts/test-fault-40.mjs [http://localhost:3150] [shotsDir or ""] [only cases matching this]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], ONLY = new RegExp(process.argv[4] ?? '')
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const PHONE = { width: 360, height: 740 }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : String(extra).slice(0, 400)); if (!ok) bad++ }
const W = {
  th: { shift: 'เปิด/ปิดกะ', more: 'ฝึกขาย / แจ้งปัญหา', go: /^(ต่อไป|เริ่มกะ)/, waiting: 'เครื่องนี้ยังมีบิลที่ไม่เข้าระบบ', sent: 'ส่งบิลที่ค้างเสร็จแล้ว', some: 'บิลที่ค้างเข้าระบบแล้วบางใบ', refused: 'บิลที่ระบบไม่รับ', unread: 'เครื่องนี้ตรวจไม่ได้ว่ามีบิล' },
  lo: { shift: 'ເປີດ/ປິດກະ', more: 'ຝຶກຂາຍ / ແຈ້ງບັນຫາ', go: /^(ຕໍ່ໄປ|ເລີ່ມກະ)/, waiting: 'ເຄື່ອງນີ້ຍັງມີບິນທີ່ບໍ່ເຂົ້າລະບົບ', sent: 'ສົ່ງບິນທີ່ຄ້າງແລ້ວ', some: 'ບິນທີ່ຄ້າງເຂົ້າລະບົບແລ້ວບາງໃບ', refused: 'ບິນທີ່ລະບົບບໍ່ຮັບ' },
  en: { shift: 'Open/close shift', more: 'Practise / report', go: /^(Next|Start)/i, waiting: 'on this device are not in the system yet', sent: 'waiting bills have been sent', some: 'Some of the waiting bills got in', refused: 'the system refused' },
}
const OPEN = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 500000, carried_over: 500000, opening_reason: null, counted_at: null, counted_by: null }
let made = 0
const bill = (more = {}) => ({ id: `aaaaaaaa-0000-4000-8000-${String(++made).padStart(12, '0')}`, createdAt: Date.now(), attempts: 0, lastAttempt: null, payload: { fn: 'checkout_order', args: { p_cart: [{ recipe_id: RECIPES[2].id, qty: 1, customization: null }], p_expected_total: 28000, p_payment_method: 'cash', p_amount_received: 28000, p_discount_lak: 0, p_queue_number: 900 + made }, summary: { items: [{ name: 'Croissant', qty: 1, price: 28000 }], received: 28000 } }, ...more })

const queue = (p, rows = []) => p.evaluate(rows => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('pending-orders', 'readwrite'), store = tx.objectStore('pending-orders')
    for (const row of rows) store.put(row)
    const all = store.getAll()
    tx.oncomplete = () => { open.result.close(); done(all.result) }
  }
}), rows)

/** Takes away the pause between two sends. Read and written in one go: a bill sent in between must not be put back. */
const noPause = p => p.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('pending-orders', 'readwrite'), store = tx.objectStore('pending-orders'), all = store.getAll()
    all.onsuccess = () => { for (const row of all.result) if (!row.rejected) store.put({ ...row, lastAttempt: null }) }
    tx.oncomplete = () => { open.result.close(); done() }
  }
}))

/** A till with these bills on the device and the drawer window open. d.send: what the server does with a bill. */
async function till(browser, { look = 'new', lang = 'th', size, bills = [], session = null, before } = {}) {
  const x = await openPos(browser, APP, { look, lang, size }), p = x.page, w = W[lang], box = p.getByRole('dialog')
  const d = { cash: 500000, session, opens: [], states: 0, failState: false, holdState: null, send: () => 'down' }
  await x.context.route(u => /^\/rest\/v1\/rpc\/(cash_|checkout_order$)/.test(u.pathname), async route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    const fn = new URL(route.request().url()).pathname.split('/').pop(), args = route.request().postDataJSON()
    const answer = (body, status = 200) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {})
    const refuse = message => answer({ code: '22023', message }, 400)
    if (fn === 'checkout_order') {
      const what = d.send(args)
      if (what === 'down') return answer({ message: 'down' }, 503)
      if (what !== 'ok') return refuse(what)
      if (d.session) return refuse('SALE_TOO_OLD: sold before the open drawer session')
      d.cash += args.p_expected_total
      return answer({ queue_number: args.p_queue_number, change_lak: 0, discount_lak: 0, stock_warnings: [] })
    }
    if (fn === 'cash_session_state') {
      d.states++
      if (d.failState) return answer({ message: 'network' }, 503)
      const now = { session: d.session, carried_over: d.cash, cash_since_count: d.cash - 500000, carried_from: { counted_at: '2026-01-01T10:00:00Z', counted_by: 'Noi' }, movements: [], sales: { bills: 1, void_bills: 0, by_method: { cash: { bills: 1 } }, total: 28000 }, result: null }
      await d.holdState?.()
      return answer(now)
    }
    if (fn === 'cash_session_open') {
      d.opens.push(args)
      if (args.p_opening_cash !== d.cash && !args.p_reason) return refuse('REASON_REQUIRED')
      d.session = { ...OPEN, opening_cash: args.p_opening_cash, carried_over: d.cash, opening_reason: args.p_reason }
      return answer({ ok: true })
    }
    return refuse(`no stub for ${fn}`)
  })
  const t = { x, p, d, box, w }
  t.sees = (text, ms = 2500) => box.getByText(text).first().waitFor({ timeout: ms }).then(() => true, () => false)
  t.soft = job => job.then(() => true, () => false)
  t.window = async () => {
    if (size && look === 'new') await p.getByRole('button', { name: w.more }).click()
    await p.getByRole('button', { name: w.shift }).first().click()
  }
  t.go = (how = 'click') => t.soft(box.getByRole('button', { name: w.go }).last()[how]({ timeout: 2500 }))
  t.pad = async digits => { for (const n of digits) if (!await t.soft(box.locator('button', { hasText: new RegExp(`^${n}$`) }).click({ timeout: 2500 }))) return false; return true }
  // the amount as offered, then the PIN step, the PIN and start
  t.open = async (how = 'click') => { await t.go(); await t.pad('1111'); await t.go(how); await p.waitForTimeout(600) }
  /** Lets the waiting bills go now instead of after the pause between two sends. */
  t.sendNow = async done => {
    for (let i = 0; i < 40; i++) {
      const rows = await queue(p)
      if (done(rows)) return true
      if (rows.every(r => r.rejected)) return false // nothing goes out any more
      await noPause(p)
      await p.evaluate(() => window.dispatchEvent(new Event('alan:replay-offline-queue')))
      await p.waitForTimeout(400)
    }
    return false
  }
  t.says = async text => (await t.text()).includes(text)
  t.shot = name => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png` })
  t.text = async () => (await box.count()) ? box.first().innerText() : 'no window'
  await queue(p, bills)
  await before?.(t)
  await t.window()
  if (!d.holdState) await box.getByText('500,000').first().waitFor()
  return t
}

const cases = []
const run = (name, opts, steps) => ONLY.test(name) && cases.push(async browser => {
  let t
  try { t = await till(browser, opts); await steps(t, name) } catch (e) { check(`${name}: finished`, false, e) } finally { await t?.x.context.close() }
})
const empty = rows => rows.length === 0

for (const look of ['new', 'classic']) {
  run(`${look}: no bills`, { look }, async (t, name) => {
    await t.go(); await t.pad('11'); await t.go()
    check(`${name}: a short PIN opens nothing`, t.d.opens.length === 0)
    await t.pad('11'); await t.go('dblclick'); await t.p.waitForTimeout(800)
    check(`${name}: opens, once, also when pressed twice`, t.d.opens.length === 1 && t.d.session?.opening_cash === 500000 && !t.x.errors.length, JSON.stringify([t.d.opens, t.x.errors]))
  })

  run(`${look}: a bill waits`, { look, bills: [bill()] }, async (t, name) => {
    const { d, p } = t
    // counted with the money of the waiting bill in it, as the evidence tells it
    for (let i = 0; i < 6; i++) await t.soft(t.box.locator('button', { hasText: /^(⌫|ลบ)$/ }).click({ timeout: 2500 }))
    await t.pad('528000'); await t.soft(t.box.locator('input:not([type=password])').first().fill('ขายก่อนเปิดกะ', { timeout: 2500 }))
    await t.open()
    check(`${name}: the shift does not open`, d.opens.length === 0 && !d.session, JSON.stringify(d.opens))
    check(`${name}: she is told why`, await t.sees(t.w.waiting), await t.text())
    await t.shot(`waiting-${look}`)
    for (let i = 0; i < 3; i++) { await t.go('dblclick'); await t.pad('1111') }
    await p.waitForTimeout(500)
    check(`${name}: pressing on and on does not open it`, d.opens.length === 0 && !d.session, JSON.stringify(d.opens))
    d.send = () => 'ok'
    check(`${name}: then the bill gets in`, await t.sendNow(empty), JSON.stringify(await queue(p)))
    check(`${name}: the new amount is offered and she is told to count again`, await t.sees('528,000') && await t.sees(t.w.sent), await t.text())
    await t.shot(`sent-${look}`)
    await t.go(); await t.go(); await p.waitForTimeout(400)
    check(`${name}: no PIN is left from before`, d.opens.length === 0, JSON.stringify(d.opens))
    await t.pad('1111'); await t.go('dblclick'); await p.waitForTimeout(800)
    check(`${name}: the shift opens once with the bill in it, without a reason`, d.opens.length === 1 && d.session?.opening_cash === 528000 && d.session.opening_reason === null && !t.x.errors.length, JSON.stringify([d.opens, t.x.errors]))
  })

  run(`${look}: a bill tried 10 times`, { look, bills: [bill({ attempts: 12, lastError: '', unsure: true })] }, async (t, name) => {
    await t.open()
    check(`${name}: it holds the opening too, and says so`, t.d.opens.length === 0 && await t.sees(t.w.waiting), JSON.stringify(t.d.opens) + await t.text())
  })

  run(`${look}: a refused bill`, { look, bills: [bill({ attempts: 1, rejected: 'PRICE_CHANGED', refused: 'PRICE_CHANGED', unsure: false })] }, async (t, name) => {
    check(`${name}: she is warned before opening`, await t.sees(t.w.refused), await t.text())
    await t.shot(`refused-${look}`)
    await t.go(); await t.pad('1111')
    check(`${name}: the warning is still there at the PIN`, await t.sees(t.w.refused), await t.text())
    await t.go(); await t.p.waitForTimeout(600)
    check(`${name}: the shop can still open its shift`, t.d.opens.length === 1 && !!t.d.session, JSON.stringify(t.d.opens))
  })

  run(`${look}: unreadable storage`, { look, before: t => t.p.evaluate(() => { IDBDatabase.prototype.transaction = () => { throw new Error('storage broken') } }) }, async (t, name) => {
    check(`${name}: it is said`, await t.sees(t.w.unread), await t.text())
    await t.shot(`unreadable-${look}`)
    await t.open()
    check(`${name}: the shop can still open its shift`, t.d.opens.length === 1 && !!t.d.session, JSON.stringify(t.d.opens))
  })
}

run('nothing pressed yet when the bill gets in', { bills: [bill()] }, async (t, name) => {
  t.d.send = () => 'ok'
  await t.sendNow(empty)
  check(`${name}: the old amount does not stay`, await t.sees('528,000') && await t.sees(t.w.sent), await t.text())
})

let release
run('the old amount is answered last', { bills: [bill()], before: t => { let n = 0; const held = new Promise(ok => { release = ok }); t.d.holdState = () => n++ ? null : held } }, async (t, name) => {
  await t.p.waitForTimeout(500)
  t.d.send = () => 'ok'
  await t.sendNow(empty)
  await t.sees('528,000')
  release(); await t.p.waitForTimeout(800)
  check(`${name}: the new amount stays`, /528,000/.test(await t.text()), await t.text())
})

run('internet goes away with the window open', { bills: [bill()] }, async (t, name) => {
  const { x, d } = t
  await x.context.setOffline(true)
  await t.open()
  check(`${name}: nothing opens, she is told why`, d.opens.length === 0 && await t.sees(t.w.waiting), await t.text())
  d.send = () => 'ok'
  await x.context.setOffline(false)
  await t.sendNow(empty)
  await t.sees('528,000'); await t.open()
  check(`${name}: back again, the bill goes first and the shift opens with it`, d.session?.opening_cash === 528000 && d.cash === 528000, JSON.stringify([d.cash, d.opens]))
})

run('window closed and page reloaded', { bills: [bill()] }, async (t, name) => {
  const { p, d } = t
  await t.open()
  await p.keyboard.press('Escape'); await t.soft(t.box.waitFor({ state: 'detached', timeout: 3000 }))
  await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
  await t.window(); await t.sees(/500,000|528,000/); await t.open()
  check(`${name}: still held`, d.opens.length === 0 && !d.session && (await queue(p)).length === 1, JSON.stringify(d.opens))
})

const allRefused = rows => rows.every(r => r.rejected)
for (const look of ['new', 'classic']) {
  run(`${look}: the bill is refused while she waits`, { look, bills: [bill()] }, async (t, name) => {
    const { d, p, w } = t
    await t.go()
    check(`${name}: held first`, await t.sees(w.waiting), await t.text())
    d.send = () => 'Insufficient stock'
    await t.sendNow(allRefused)
    const warned = await t.sees(w.refused)
    await p.waitForTimeout(800)
    check(`${name}: only the refused-bill warning, not that it was sent or still goes by itself`, warned && !await t.says(w.sent) && !await t.says(w.some) && !await t.says(w.waiting), await t.text())
    await t.shot(`refused-while-waiting-${look}`)
    const before = d.opens.length
    await t.open()
    check(`${name}: then the shift can be opened`, before === 0 && d.opens.length === 1, JSON.stringify(d.opens))
  })

  const a = bill(), b = bill()
  run(`${look}: one bill gets in, then the other is refused`, { look, bills: [a, b] }, async (t, name) => {
    const { d, p, w } = t
    await t.go()
    d.send = args => args.p_queue_number === a.payload.args.p_queue_number ? 'ok' : 'down'
    await t.sendNow(rows => rows.length === 1); await p.waitForTimeout(500)
    check(`${name}: still held, for one bill now`, await t.says(`${w.waiting} 1 ใบ`), await t.text())
    d.send = () => 'PRICE_CHANGED'
    await t.sendNow(allRefused)
    const amount = await t.sees('528,000')
    check(`${name}: the new amount and the warning, not that all were sent`, amount && await t.sees(w.some) && await t.sees(w.refused) && !await t.says(w.sent) && !await t.says(w.waiting), await t.text())
    await t.shot(`one-in-one-refused-${look}`)
    await t.open()
    check(`${name}: the shift opens with the bill that got in`, d.opens.length === 1 && d.session?.opening_cash === 528000, JSON.stringify(d.opens))
  })
}

run('what she typed stays when the bill is refused', { bills: [bill()] }, async (t, name) => {
  await t.pad('450000'); await t.go()
  t.d.send = () => 'PRICE_CHANGED'
  await t.sendNow(allRefused); await t.sees(t.w.refused); await t.p.waitForTimeout(500)
  check(name, await t.says('450,000') && await t.says(t.w.refused) && !await t.says(t.w.sent), await t.text())
})

run('all sent, then a bill from another tab is refused', { bills: [bill()] }, async (t, name) => {
  const { d, x, w } = t
  d.send = () => 'ok'
  await t.sendNow(empty)
  const said = await t.sees(w.sent)
  d.send = () => 'down'
  const tab = await x.context.newPage()
  await tab.goto(`${APP}/manifest.json`)
  await queue(tab, [bill()]); await tab.evaluate(() => new BroadcastChannel('alan-offline-queue').postMessage(null))
  await t.p.waitForTimeout(600)
  check(`${name}: it no longer says all are sent`, said && !await t.says(w.sent), await t.text())
  d.send = () => 'PRICE_CHANGED'
  await t.sendNow(allRefused)
  check(`${name}: only the warning is left`, await t.sees(w.refused) && !await t.says(w.sent) && !await t.says(w.some), await t.text())
})

run('all sent, then a bill comes from another tab already refused', { bills: [bill()] }, async (t, name) => {
  const { d, x, w } = t
  d.send = () => 'ok'
  await t.sendNow(empty)
  const said = await t.sees(w.sent)
  const tab = await x.context.newPage()
  await tab.goto(`${APP}/manifest.json`)
  await queue(tab, [bill({ attempts: 1, rejected: 'PRICE_CHANGED', refused: 'PRICE_CHANGED', unsure: false })]); await tab.evaluate(() => new BroadcastChannel('alan-offline-queue').postMessage(null))
  const warned = await t.sees(w.refused)
  check(`${name}: the warning, "count again", and not that all are sent`, said && warned && await t.says(w.some) && !await t.says(w.sent), await t.text())
})

run('the new amount cannot be read at first', { bills: [bill()] }, async (t, name) => {
  const { d, box, w } = t, retry = box.getByRole('button', { name: 'ลองใหม่' })
  d.failState = true; d.send = () => 'ok'
  await t.sendNow(empty)
  const failed = await t.soft(retry.waitFor({ timeout: 3000 }))
  d.failState = false
  await t.soft(retry.click({ timeout: 2500 }))
  check(`${name}: after "try again" the new amount and what to do`, failed && await t.sees('528,000') && await t.sees(w.sent), await t.text())
})

run('low screen (phone on its side)', { size: { width: 740, height: 360 }, bills: [bill({ attempts: 1, rejected: 'PRICE_CHANGED', refused: 'PRICE_CHANGED', unsure: false })] }, async (t, name) => {
  const room = await t.p.evaluate(() => {
    let el = [...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === '7')
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement
    return el?.clientHeight ?? 0
  })
  check(`${name}: the warning leaves room for the amount and the keys`, await t.sees(t.w.refused) && room >= 120, `${room}px`)
  await t.shot('low-refused')
})

const first = bill(), second = bill()
run('two bills, one gets in', { bills: [first, second] }, async (t, name) => {
  const { d } = t
  d.send = args => args.p_queue_number === first.payload.args.p_queue_number ? 'ok' : 'down'
  await t.sendNow(rows => rows.length === 1)
  await t.open()
  check(`${name}: still held for the other`, d.opens.length === 0 && await t.sees(t.w.waiting), JSON.stringify(d.opens) + await t.text())
})

run('a shift is open already', { session: OPEN, bills: [bill()] }, async (t, name) => {
  await t.box.getByRole('button', { name: /จ่ายออก|จ่ายเงินออก/ }).first().click()
  await t.pad('45000')
  t.d.send = () => 'PRICE_CHANGED'
  await t.sendNow(rows => rows.every(r => r.rejected)); await t.p.waitForTimeout(600)
  check(`${name}: what is being typed for a pay-out stays`, /45,000/.test(await t.text()) && !/เปิดกะ:/.test(await t.text()), await t.text())
})

for (const [look, lang] of [['new', 'th'], ['classic', 'th'], ['new', 'lo'], ['new', 'en']]) {
  run(`phone ${look} ${lang}`, { look, lang, size: PHONE, bills: [bill(), bill({ attempts: 1, rejected: 'PRICE_CHANGED', refused: 'PRICE_CHANGED', unsure: false })] }, async (t, name) => {
    const { p, d, w } = t
    await t.open()
    const told = t.box.getByText(w.waiting).first(), warned = await t.sees(w.refused)
    const seen = await t.sees(w.waiting) ? await told.boundingBox() : null
    check(`${name}: held, and the message is on the screen in the right language`, d.opens.length === 0 && warned && seen && seen.y >= 0 && seen.y + seen.height <= PHONE.height && seen.x >= 0 && seen.x + seen.width <= PHONE.width, JSON.stringify([seen, d.opens]) + await t.text())
    check(`${name}: nothing sticks out sideways`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await t.shot(`phone-waiting-${look}-${lang}`)
    d.send = () => 'ok'
    await t.sendNow(rows => rows.every(r => r.rejected))
    const again = await t.sees('528,000') && await t.sees(w.some) && await t.sees(w.refused) && !await t.says(w.sent)
    check(`${name}: the new amount and what to do are shown`, again, await t.text())
    await t.shot(`phone-sent-${look}-${lang}`)
    await t.open()
    check(`${name}: the shift opens with the bill in it`, d.opens.length === 1 && d.session?.opening_cash === 528000, JSON.stringify(d.opens))
  })
}

const browser = await launch()
await Promise.all(Array.from({ length: 6 }, async () => { while (cases.length) await cases.shift()(browser) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
