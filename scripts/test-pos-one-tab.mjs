// One device, two tabs of the POS: a bill is sold once. Also what a reload in the middle of a payment does, and the
// strip that says no shift is open. Stub only, see pos-look-stub.mjs.
//   node scripts/test-pos-one-tab.mjs [http://localhost:3150] [shotsDir]   (ONLY="two quick" runs the cases with that in their name)
import { mkdirSync } from 'node:fs'
import { openPos, launch } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const LOOKS = {
  new: { pay: p => p.getByRole('button', { name: 'รับเงิน', exact: true }).first(), done: /^รับเงินแล้ว/, again: 'บิลใหม่', item: p => p.locator('main button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.locator('aside').getByText('ครัวซองต์'),
    hold: async p => { await p.locator('aside').getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click(); const d = p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }); await d.getByLabel('ชื่อลูกค้า').fill('Table 4'); await d.getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click() }, list: p => p.getByRole('button', { name: /^เรียกบิลที่พักไว้/ }).click(),
    bigDiscount: async p => { await p.getByRole('button', { name: 'ส่วนลด', exact: true }).click(); await p.locator('aside button', { hasText: 'ใส่จำนวนเอง' }).click(); await p.getByPlaceholder('จำนวนเงิน').fill('10000'); await p.getByPlaceholder('เหตุผล').fill('แก้วแตก') }, pin: p => p.getByPlaceholder('PIN ผู้จัดการ').fill('1234') },
  classic: { pay: p => p.locator('button', { hasText: /ชำระเงิน/ }).first(), done: /^ยืนยันชำระ/, again: 'ทำออเดอร์ใหม่', item: p => p.locator('button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.getByText('ชำระเงิน 28,000 LAK'),
    hold: async p => { await p.locator('button', { hasText: /พักออเดอร์$/ }).click(); await p.getByPlaceholder('(ไม่บังคับ)').fill('Table 4'); await p.locator('button', { hasText: /^พักออเดอร์$/ }).last().click() }, list: p => p.locator('button', { hasText: /^📋 พัก/ }).first().click(),
    bigDiscount: async p => { await p.locator('button', { hasText: 'อื่นๆ' }).click(); await p.getByPlaceholder('จำนวนเงิน').fill('10000'); await p.getByPlaceholder('เหตุผล...').fill('แก้วแตก') }, pin: p => p.getByLabel('PIN ผู้จัดการสำหรับส่วนลด').fill('1234') },
}
const browser = await launch()
async function run(name, look, steps, opts = {}) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return
  const x = await openPos(browser, APP, { look, ...opts }), L = LOOKS[look], u = {
    ...L, elsewhere: p => p.getByText('หน้าขายเปิดอยู่ในอีกแท็บ'), here: p => p.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }),
    second: async () => { const q = await x.context.newPage(); q.setDefaultTimeout(20000); q.on('pageerror', e => x.errors.push(String(e))); await q.goto(APP + '/pos', { timeout: 30000 }); return q },
    ready: p => L.item(p).waitFor({ timeout: 25000 }),
    press: async p => { await L.pay(p).click(); await p.getByRole('button', { name: 'พอดี', exact: true }).click(); await p.getByRole('button', { name: L.done }).click(); await p.waitForTimeout(150); while (await p.getByText('ยังโหลดข้อมูลร้านไม่เสร็จ').count()) { await p.waitForTimeout(300); await p.getByRole('button', { name: L.done }).click() } /* as the screen asks */ },
    bills: () => x.state.rpc.filter(r => r.fn === 'checkout_order'), ids: () => new Set(u.bills().map(r => r.args.p_client_uuid)).size,
  }
  const until = async (f, ms = 8000) => { const end = Date.now() + ms; while (!(await f()) && Date.now() < end) await new Promise(r => setTimeout(r, 100)); return f() }
  try { await steps(x.page, u, x, until); check(`${look}: ${name}, no page errors`, !x.errors.length, x.errors.join().slice(0, 300)) }
  catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 500)) }
  await x.context.close()
}
const cart = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length)

await Promise.all(['new', 'classic'].map(async look => {
  await run('two tabs', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor()
    const q = await u.second(); await u.elsewhere(q).waitFor()
    check(`${look}: the second tab says so and shows no bill to sell`, await u.pay(q).count() === 0)
    if (SHOTS) await q.screenshot({ path: `${SHOTS}/elsewhere-${look}.png` })
    await u.here(q).click(); await u.inBill(q).waitFor(); await u.elsewhere(p).waitFor()
    check(`${look}: moved here with its bill, the first tab lets go`, await u.pay(p).count() === 0)
    await u.press(q); await q.getByRole('button', { name: u.again }).waitFor()
    check(`${look}: sold once`, u.bills().length === 1)
    await u.here(p).click(); await u.ready(p); await until(async () => await u.inBill(p).count() === 0)
    check(`${look}: back in the first tab the bill is gone`, await u.inBill(p).count() === 0 && await cart(p) === 0)
  })
  await run('the first tab is closed', look, async (p, u) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor()
    await p.close(); await u.inBill(q).waitFor(); check(`${look}: the second goes on by itself, with the bill`, true)
    await u.press(q); await q.getByRole('button', { name: u.again }).waitFor(); check(`${look}: and sells`, u.bills().length === 1)
  })
  await run('the first tab hangs', look, async (p, u) => {
    const q = await u.second(); await u.elsewhere(q).waitFor()
    p.evaluate(() => { const end = Date.now() + 6000; while (Date.now() < end); }).catch(() => {}); await q.waitForTimeout(300)
    const from = Date.now(); await u.here(q).click(); await u.ready(q); check(`${look}: a hung tab does not hold the POS`, Date.now() - from < 5000, `${Date.now() - from} ms`)
  })
  await run('reload', look, async (p, u) => {
    await u.item(p).click(); await u.inBill(p).waitFor()
    for (let i = 0; i < 3; i++) { await p.reload(); await u.inBill(p).waitFor() }
    check(`${look}: a reload keeps the POS and the bill`, await u.elsewhere(p).count() === 0)
  })
  for (const how of ['moved to another tab', 'reloaded', 'first tab closed']) await run(`payment pressed, no answer yet, ${how}`, look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); let go; x.state.hold.checkout_order = new Promise(r => { go = r })
    const q = how === 'reloaded' ? p : await u.second(); await u.press(p); await until(() => u.bills().length === 1)
    if (how === 'reloaded') await p.reload(); else if (how === 'first tab closed') await p.close(); else await u.here(q).click()
    const told = q.getByRole('button', { name: 'เข้าใจแล้ว', exact: true }); await told.waitFor()
    if (SHOTS) await q.screenshot({ path: `${SHOTS}/kept-${how.replace(/\W+/g, '-')}-${look}.png` })
    await told.click(); await u.ready(q); check(`${look}: ${how}: the bill is not on screen to sell again`, await u.inBill(q).count() === 0 && await cart(q) === 0)
    await until(() => u.bills().length > 1); go(); delete x.state.hold.checkout_order
    const waiting = () => q.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('alan-cafe-offline'); r.onerror = () => no(r.error); r.onsuccess = () => { const all = r.result.transaction([...r.result.objectStoreNames].filter(n => /order/.test(n))).objectStore([...r.result.objectStoreNames].find(n => /order/.test(n))).count(); all.onsuccess = () => ok(all.result) } }))
    check(`${look}: ${how}: sent again under the same number, so the database keeps one bill`, u.ids() === 1 && u.bills().length > 1 && u.bills().at(-1).args.p_created_at && await until(async () => await waiting() === 0), `${u.bills().length} sent, ${u.ids()} ids`)
    await u.item(q).click(); await u.inBill(q).waitFor(); await q.waitForTimeout(500); check(`${look}: ${how}: the late answer does not touch the next bill`, await u.inBill(q).count() === 1 && await cart(q) === 1)
    await u.press(q); await q.getByRole('button', { name: u.again }).waitFor(); check(`${look}: ${how}: the next bill is a bill of its own`, u.ids() === 2)
  })
  await run('two quick taps on "use this tab"', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor()
    await u.here(q).evaluate(b => { b.click(); b.click() }); await u.inBill(q).waitFor({ timeout: 20000 }); await q.waitForTimeout(500)
    check(`${look}: two quick taps: sells here, and only here`, await u.pay(q).count() === 1 && await u.elsewhere(p).count() === 1)
    await u.here(p).evaluate(b => { b.click(); b.click(); b.click() }); await u.ready(p); await until(async () => await u.elsewhere(q).count() === 1); check(`${look}: and back again the same way`, await u.pay(q).count() === 0 && await u.pay(p).count() === 1)
  })
  // the answer to a request comes back after the POS moved away; `there and back` returns to the first tab before it comes
  const waits = async (x, method) => { let go, asked; const free = new Promise(r => { go = r }), sent = new Promise(r => { asked = r }); await x.context.route(v => v.pathname.endsWith('/held_orders'), async r => { if (r.request().method() !== method) return r.fallback(); asked(); await free; await r.fallback() }); return { go, sent } }
  for (const back of [false, true]) await run(`moved while a bill is being held${back ? ', there and back' : ''}`, look, async (p, u, x) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor(); const w = await waits(x, 'POST')
    await u.hold(p); await w.sent; await u.here(q).click(); await u.elsewhere(p).waitFor(); const at = back ? p : q
    if (back) { await u.here(p).click(); await u.elsewhere(q).waitFor() }
    await at.waitForTimeout(700); check(`${look}: nothing to sell until it is held`, await u.pay(at).count() === 0)
    w.go(); await u.ready(at); await at.waitForTimeout(500)
    check(`${look}: the bill is on the held list and not on the till as well`, x.state.held.length === 1 && await cart(at) === 0 && await u.inBill(at).count() === 0, `${x.state.held.length} held, ${await cart(at)} on the till`)
  })
  for (const back of [false, true]) await run(`moved while a held bill is brought back${back ? ', there and back' : ''}`, look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); await u.hold(p); await until(() => x.state.held.length === 1); await until(async () => await cart(p) === 0)
    const q = await u.second(); await u.elsewhere(q).waitFor(); const w = await waits(x, 'DELETE'); await u.list(p); await p.locator('button', { hasText: 'เรียกคืน' }).click(); await w.sent
    await u.here(q).click(); await u.elsewhere(p).waitFor(); const at = back ? p : q; if (back) { await u.here(p).click(); await u.elsewhere(q).waitFor() }
    await at.waitForTimeout(700); w.go(); await u.inBill(at).waitFor({ timeout: 20000 }); await at.waitForTimeout(500)
    check(`${look}: the bill is on the till, and only there`, x.state.held.length === 0 && await cart(at) === 1 && !await at.evaluate(() => localStorage.getItem('pos_held_unsure')))
  })
  await run('the line drops while moving with a bill that is brought back', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); await u.hold(p); await until(() => x.state.held.length === 1); await until(async () => await cart(p) === 0)
    const q = await u.second(); await u.elsewhere(q).waitFor(); let go, asked; const free = new Promise(r => { go = r }), sent = new Promise(r => { asked = r })
    await x.context.route(v => v.pathname.endsWith('/held_orders'), async r => { if (r.request().method() !== 'DELETE' || go.used) return r.fallback(); go.used = true; asked(); await free; x.state.held = []; await r.abort() })
    await u.list(p); await p.locator('button', { hasText: 'เรียกคืน' }).click(); await sent; await u.here(q).click(); await u.elsewhere(p).waitFor(); go(); await u.ready(q)
    await u.list(q); await q.locator('button', { hasText: 'เรียกคืน' }).click(); check(`${look}: taken by the lost request: still on the list, and comes back`, await until(async () => await cart(q) === 1))
  })
  await run('the first tab hangs while it holds a bill', look, async (p, u, x) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor(); const w = await waits(x, 'POST'); await u.hold(p); await w.sent
    p.evaluate(() => { const end = Date.now() + 25000; while (Date.now() < end); }).catch(() => {}); await q.waitForTimeout(300); const from = Date.now(); await u.here(q).click(); await u.ready(q); check(`${look}: the other tab sells after a short wait`, Date.now() - from < 20000, `${Date.now() - from} ms`); w.go()
  })
  // the hung tab wakes up after the other one stopped waiting for it, and only then sees the answer the server gave long ago
  for (const what of ['holds', 'brings back']) await run(`the first tab hangs while it ${what} a bill, and wakes up later`, look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); if (what === 'brings back') { await u.hold(p); await until(() => x.state.held.length === 1); await until(async () => await cart(p) === 0) }
    const q = await u.second(); await u.elsewhere(q).waitFor()
    // the answer is ready but is handed to the page only after it wakes: its own 10 s limit must not hide the case
    await p.evaluate(() => { AbortSignal.timeout = () => new AbortController().signal }); const w = await waits(x, what === 'holds' ? 'POST' : 'DELETE')
    if (what === 'holds') await u.hold(p); else { await u.list(p); await p.locator('button', { hasText: 'เรียกคืน' }).click() }
    await w.sent; const taken = x.state.held; if (what === 'brings back') x.state.held = [] /* the server did it at once, only the answer is late */
    await u.here(q).click(); await u.ready(q); if (await cart(q) === 0) await u.item(q).click(); await u.inBill(q).waitFor()
    const mine = await q.evaluate(() => localStorage.getItem('pos_cart')); x.state.held = taken; w.go(); await until(() => x.state.writes.some(r => what === 'holds' ? r.insert : r.delete)); await p.waitForTimeout(800)
    check(`${look}: ${what}, wakes up later: the bill of the tab that sells is left alone`, await q.evaluate(() => localStorage.getItem('pos_cart')) === mine)
    if (what === 'brings back') check(`${look}: and the bill it took off the list is still kept on this device`, await q.evaluate(() => JSON.parse(localStorage.getItem('pos_held_unsure') ?? '[]').length) === 1)
  })
  // the worst order: the hung tab gets its answer before the news that another tab took over. A page blocked for real got
  // the news first every time it was tried, so here the news is held back by hand (late: the first tab only)
  const lateNews = () => { const locks = navigator.locks, real = locks.request.bind(locks); locks.request = (...a) => real(...a).catch(async e => { if (window.late) await new Promise(r => setTimeout(r, 30000)); throw e }) }
  for (const what of ['holds', 'brings back']) await run(`the first tab ${what} a bill and hears too late that it lost the POS`, look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); if (what === 'brings back') { await u.hold(p); await until(() => x.state.held.length === 1); await until(async () => await cart(p) === 0) }
    const q = await u.second(); await u.elsewhere(q).waitFor(); await p.evaluate(() => { window.late = true; AbortSignal.timeout = () => new AbortController().signal }); const w = await waits(x, what === 'holds' ? 'POST' : 'DELETE')
    if (what === 'holds') await u.hold(p); else { await u.list(p); await p.locator('button', { hasText: 'เรียกคืน' }).click() }
    await w.sent; const taken = x.state.held; if (what === 'brings back') x.state.held = []
    await u.here(q).click(); await u.ready(q); if (await cart(q) === 0) await u.item(q).click(); await u.inBill(q).waitFor()
    const mine = await q.evaluate(() => localStorage.getItem('pos_cart')); x.state.held = taken; w.go(); await until(() => x.state.writes.some(r => what === 'holds' ? r.insert : r.delete)); await p.waitForTimeout(800)
    check(`${look}: ${what}, late news: the bill of the tab that sells is left alone`, await q.evaluate(() => localStorage.getItem('pos_cart')) === mine)
    if (what === 'brings back') check(`${look}: late news: the bill it took off the list is still kept on this device`, await q.evaluate(() => JSON.parse(localStorage.getItem('pos_held_unsure') ?? '[]').length) === 1)
  }, { init: lateNews })
  await run('there and back while a payment waits', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor()
    let go; x.state.hold.checkout_order = new Promise(r => { go = r }); await u.press(p); await until(() => u.bills().length === 1)
    await u.here(q).click(); await q.getByRole('button', { name: 'เข้าใจแล้ว', exact: true }).click(); await u.here(p).click(); await u.ready(p)
    await u.item(p).click(); await u.inBill(p).waitFor(); go(); delete x.state.hold.checkout_order; await p.waitForTimeout(1000)
    check(`${look}: there and back: the old answer does not touch the next bill`, await cart(p) === 1 && await u.inBill(p).count() === 1 && await p.getByRole('button', { name: u.again }).count() === 0)
  })
  await run('there and back while the manager PIN is checked', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); await u.bigDiscount(p); await u.pay(p).click(); await u.pin(p); await p.getByRole('button', { name: 'พอดี', exact: true }).click()
    const q = await u.second(); await u.elsewhere(q).waitFor(); let go; x.state.hold.pos_discount_approve = new Promise(r => { go = r }); await p.getByRole('button', { name: u.done }).click(); await until(() => x.state.rpc.some(r => r.fn === 'pos_discount_approve'))
    const lessTen = page => page.getByText(look === 'new' ? /^18,000/ : 'ชำระเงิน 18,000 LAK').first() // the discount moves with the bill
    await u.here(q).click(); await lessTen(q).waitFor({ timeout: 20000 }); await u.here(p).click(); await lessTen(p).waitFor({ timeout: 20000 }); go(); await p.waitForTimeout(1000)
    check(`${look}: the old payment is not sent, the bill is on the till`, u.bills().length === 0 && await cart(p) === 1, `${u.bills().length} sent`)
  })
  await run('Esc while the payment is being sent', look, async (p, u, x, until) => {
    await u.item(p).click(); let go; x.state.hold.checkout_order = new Promise(r => { go = r }); await u.press(p); await until(() => u.bills().length === 1)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); check(`${look}: the payment window stays`, await p.getByRole('button', { name: 'พอดี', exact: true }).count() === 1)
    go(); await p.getByRole('button', { name: u.again }).waitFor(); check(`${look}: one bill`, u.bills().length === 1)
  })
  await run('no internet', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor(); const server = v => v.host === 'stub.localhost:54999', cut = c => c.abort(); await x.context.route(server, cut)
    await u.here(q).click(); await u.inBill(q).waitFor({ timeout: 20000 }); await u.press(q); await q.getByRole('button', { name: u.again }).waitFor({ timeout: 20000 }); await q.getByRole('button', { name: u.again }).click()
    check(`${look}: sold without internet after moving`, u.bills().length === 0 && await cart(q) === 0)
    await u.here(p).click(); await u.ready(p); check(`${look}: the other tab does not have it to sell again`, await cart(p) === 0)
    await x.context.unroute(server, cut); await until(() => u.bills().length > 0, 20000); await p.waitForTimeout(500); check(`${look}: sent once when the internet is back`, u.ids() === 1, `${u.bills().length}`)
  })
  const strip = p => p.getByText('ยังไม่ได้เปิดกะ', { exact: false })
  await run('no shift open', look, async (p, u) => {
    await strip(p).first().waitFor(); if (SHOTS) await p.screenshot({ path: `${SHOTS}/no-shift-${look}.png` })
    await u.item(p).click(); await u.press(p); await p.getByRole('button', { name: u.again }).waitFor(); check(`${look}: selling is not stopped`, u.bills().length === 1); await p.getByRole('button', { name: u.again }).click()
    await p.getByRole('button', { name: 'เปิดกะ', exact: true }).click(); check(`${look}: its button opens the shift window`, await p.getByText('เปิดกะ: เงินเปิดลิ้นชัก').waitFor().then(() => true))
  })
  await run('a shift is open', look, async (p, u, x) => {
    x.state.session = { id: 'c0000000-0000-4000-8000-000000000001', status: 'open', opened_at: new Date().toISOString(), opened_by: 'A', opening_cash: 0, carried_over: 0 }
    await p.reload(); await u.ready(p); await p.waitForTimeout(800); check(`${look}: no strip`, await strip(p).count() === 0)
  })
  await run('practice mode', look, async (p, u) => {
    await u.ready(p)
    await p.waitForTimeout(1000); check(`${look}: no strip in practice`, await strip(p).count() === 0)
  }, { storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } })
}))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
