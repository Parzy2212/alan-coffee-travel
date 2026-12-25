// One device, two tabs of the POS: a bill is sold once. Also what a reload in the middle of a payment does, and the
// strip that says no shift is open. Stub only, see pos-look-stub.mjs.
//   node scripts/test-pos-one-tab.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { openPos, launch } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const LOOKS = {
  new: { pay: p => p.getByRole('button', { name: 'รับเงิน', exact: true }).first(), done: /^รับเงินแล้ว/, again: 'บิลใหม่', item: p => p.locator('main button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.locator('aside').getByText('ครัวซองต์') },
  classic: { pay: p => p.locator('button', { hasText: /ชำระเงิน/ }).first(), done: /^ยืนยันชำระ/, again: 'ทำออเดอร์ใหม่', item: p => p.locator('button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.getByText('ชำระเงิน 28,000 LAK') },
}
const browser = await launch()
async function run(name, look, steps, opts = {}) {
  const x = await openPos(browser, APP, { look, ...opts }), L = LOOKS[look], u = {
    ...L, elsewhere: p => p.getByText('หน้าขายเปิดอยู่ในอีกแท็บ'), here: p => p.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }),
    second: async () => { const q = await x.context.newPage(); q.setDefaultTimeout(8000); q.on('pageerror', e => x.errors.push(String(e))); await q.goto(APP + '/pos', { timeout: 30000 }); return q },
    ready: p => L.item(p).waitFor({ timeout: 25000 }),
    press: async p => { await L.pay(p).click(); await p.getByRole('button', { name: 'พอดี', exact: true }).click(); await p.getByRole('button', { name: L.done }).click() },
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
  await run('the first tab is closed', look, async (p, u, x) => {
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
  await run('Esc while the payment is being sent', look, async (p, u, x, until) => {
    await u.item(p).click(); let go; x.state.hold.checkout_order = new Promise(r => { go = r }); await u.press(p); await until(() => u.bills().length === 1)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); check(`${look}: the payment window stays`, await p.getByRole('button', { name: 'พอดี', exact: true }).count() === 1)
    go(); await p.getByRole('button', { name: u.again }).waitFor(); check(`${look}: one bill`, u.bills().length === 1)
  })
  await run('no internet', look, async (p, u, x, until) => {
    await u.item(p).click(); await u.inBill(p).waitFor(); const q = await u.second(); await u.elsewhere(q).waitFor(); const server = v => v.host === 'stub.localhost:54999', cut = c => c.abort(); await x.context.route(server, cut)
    await u.here(q).click(); await u.inBill(q).waitFor({ timeout: 20000 }); await q.waitForTimeout(11000) /* the shop is taken from the device after 10 s without an answer */; await u.press(q); await q.getByRole('button', { name: u.again }).waitFor({ timeout: 20000 }); await q.getByRole('button', { name: u.again }).click()
    check(`${look}: sold without internet after moving`, u.bills().length === 0 && await cart(q) === 0)
    await u.here(p).click(); await u.ready(p); check(`${look}: the other tab does not have it to sell again`, await cart(p) === 0)
    await x.context.unroute(server, cut); await until(() => u.bills().length > 0, 20000); await p.waitForTimeout(500); check(`${look}: sent once when the internet is back`, u.ids() === 1, `${u.bills().length}`)
  })
  const strip = p => p.getByText('ยังไม่ได้เปิดกะ', { exact: false })
  await run('no shift open', look, async (p, u, x) => {
    await strip(p).first().waitFor(); if (SHOTS) await p.screenshot({ path: `${SHOTS}/no-shift-${look}.png` })
    await u.item(p).click(); await u.press(p); await p.getByRole('button', { name: u.again }).waitFor(); check(`${look}: selling is not stopped`, u.bills().length === 1); await p.getByRole('button', { name: u.again }).click()
    await p.getByRole('button', { name: 'เปิดกะ', exact: true }).click(); check(`${look}: its button opens the shift window`, await p.getByText('เปิดกะ: เงินเปิดลิ้นชัก').waitFor().then(() => true))
  })
  await run('a shift is open', look, async (p, u, x) => {
    x.state.session = { id: 'c0000000-0000-4000-8000-000000000001', status: 'open', opened_at: new Date().toISOString(), opened_by: 'A', opening_cash: 0, carried_over: 0 }
    await p.reload(); await u.ready(p); await p.waitForTimeout(800); check(`${look}: no strip`, await strip(p).count() === 0)
  })
  await run('practice mode', look, async (p, u, x) => {
    await u.ready(p)
    await p.waitForTimeout(1000); check(`${look}: no strip in practice`, await strip(p).count() === 0)
  }, { storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } })
}))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
