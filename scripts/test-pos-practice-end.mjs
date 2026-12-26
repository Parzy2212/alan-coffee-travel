// Practice (test) mode ends by itself after 30 minutes. The next bill would then be real, so the POS must say so and wait
// for an answer: with the payment window open, after a reload that cannot confirm it, and when the server refuses.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-practice-end.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const inHalfAnHour = () => new Date(Date.now() + 18e5).toISOString()
const ended = p => p.getByRole('dialog', { name: 'โหมดทดสอบจบแล้ว' })
const payBox = p => p.getByRole('button', { name: 'พอดี', exact: true })
const sold = s => s.rpc.filter(r => r.fn === 'checkout_order').map(r => r.args.p_is_test)

async function bill(p, look) {
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click()
  const add = p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ })
  if (await add.waitFor({ timeout: 1500 }).then(() => true, () => false)) await add.click()
}
const chargeButton = (p, look) => look === 'new'
  ? p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true })
  : p.locator('button', { hasText: /^ชำระเงิน/ })
const pay = async p => { await payBox(p).first().click(); await p.keyboard.press('Enter') }

const browser = await launch()
async function run(name, look, opts, steps) {
  const x = await openPos(browser, APP, { look, ...opts })
  try { await steps(x.page, x.state, x); check(`${look}: ${name}, no page errors`, !x.errors.length, x.errors.join()) }
  catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 1500)) }
  await x.context.close()
}

await Promise.all(['new', 'classic'].map(async look => {
  const practice = { storage: { pos_test_mode: inHalfAnHour() } }
  // time runs out while the payment window is open
  const runOut = async p => {
    await p.clock.install(); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    await bill(p, look); await chargeButton(p, look).click(); await payBox(p).first().click()
    await p.clock.fastForward(31 * 60e3)
  }
  await run('time runs out during payment, bill cleared', look, practice, async (p, s) => {
    await runOut(p); await p.keyboard.press('Enter'); await p.keyboard.press('Escape'); await p.clock.runFor(1000)
    check(`${look}: nothing is sold behind the notice`, sold(s).length === 0, JSON.stringify(sold(s)))
    await ended(p).waitFor()
    check(`${look}: the payment window is gone and the notice stays until answered`, await payBox(p).count() === 0)
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/practice-end-${look}.png` })
    await ended(p).getByRole('button', { name: 'ล้างบิล แล้วเริ่มขายจริง' }).click(); await ended(p).waitFor({ state: 'detached' })
    check(`${look}: the practice bill is cleared`, await chargeButton(p, look).isDisabled().catch(() => true) || await chargeButton(p, look).count() === 0)
  })
  await run('time runs out during payment, bill kept', look, practice, async (p, s) => {
    await runOut(p); await ended(p).getByRole('button', { name: 'เก็บบิลนี้ไว้ เป็นบิลจริง' }).click(); await ended(p).waitFor({ state: 'detached' })
    check(`${look}: payment does not open by itself afterwards`, await payBox(p).count() === 0)
    await chargeButton(p, look).click(); await pay(p); await p.clock.runFor(1000)
    await p.waitForFunction(() => !document.body.innerText.includes('กำลังบันทึก'))
    check(`${look}: the kept bill is then sold as a real one`, JSON.stringify(sold(s)) === '[false]', JSON.stringify(sold(s)))
  })
  await run('the server refuses to confirm practice mode after a reload', look, practice, async (p, s) => {
    s.refuse = { pos_test_mode_state: 'refused' }; await p.reload(); await ended(p).waitFor()
    await ended(p).getByRole('button', { name: 'เริ่มขายจริง', exact: true }).click(); await ended(p).waitFor({ state: 'detached' })
  })
  await run('no reply after a reload', look, practice, async (p, s, x) => {
    await x.context.route(u => u.pathname.endsWith('/rpc/pos_test_mode_state'), r => r.abort())
    const lost = p.waitForEvent('requestfailed', r => r.url().endsWith('/rpc/pos_test_mode_state')); await p.reload(); await lost; await p.waitForTimeout(500)
    check(`${look}: no reply does not end practice mode early`, await ended(p).count() === 0 && await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).count() > 0)
  })
  await run('practice ended while the device was off', look, { storage: { pos_test_mode: new Date(Date.now() - 6e4).toISOString() } }, async p => ended(p).waitFor())
  await run('the server ended practice mode', look, practice, async (p, s) => {
    s.refuse = { checkout_order: 'TEST_MODE_OFF' }
    await bill(p, look); await chargeButton(p, look).click(); await pay(p); await ended(p).waitFor()
    check(`${look}: a second Enter does not sell it as real`, await payBox(p).count() === 0 && JSON.stringify(sold(s)) === '[true]', JSON.stringify(sold(s)))
  })
  await run('slow answer after a reload', look, practice, async (p, s, x) => {
    await x.context.route(u => u.pathname.endsWith('/rpc/pos_test_mode_state'), async r => { await new Promise(ok => setTimeout(ok, 6000)); await r.fallback() })
    await p.reload(); await bill(p, look); await chargeButton(p, look).click(); await pay(p)
    await p.waitForTimeout(500)
    check(`${look}: a bill before the answer is still a practice bill`, JSON.stringify(sold(s)) === '[true]', JSON.stringify(sold(s)))
  })
  // a queued bill is sent later, outside the practice window, and the server then keeps it as a real sale
  await run('no internet in practice mode', look, practice, async (p, s) => {
    await bill(p, look); await chargeButton(p, look).click(); s.down = true; await pay(p)
    await p.getByText('โหมดทดสอบต้องต่ออินเทอร์เน็ต').waitFor()
    s.down = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(1500)
    check(`${look}: a practice bill is never queued to be sent later`, sold(s).length === 0, JSON.stringify(sold(s)))
  })
  await run('reply to a practice bill after the notice was answered', look, practice, async (p, s, x) => {
    let reply; const held = new Promise(ok => { reply = ok })
    await x.context.route(u => u.pathname.endsWith('/rpc/checkout_order'), async r => { await held; await r.fallback() })
    await p.clock.install(); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    // the last seconds pass in real time: a sale waits 10 seconds for its reply, so a jump would end that too
    const left = await p.evaluate(() => Date.parse(localStorage.getItem('pos_test_mode')) - Date.now())
    check(`${look}: a reload does not shorten practice mode`, left > 25 * 60e3, `${left} ms left`)
    await p.clock.fastForward(left - 6000); await bill(p, look); await chargeButton(p, look).click()
    const asked = p.waitForRequest(r => r.url().endsWith('/rpc/checkout_order')); await pay(p); await asked; await ended(p).waitFor()
    await ended(p).getByRole('button', { name: 'ล้างบิล แล้วเริ่มขายจริง' }).click()
    await bill(p, look); await chargeButton(p, look).click(); await payBox(p).first().waitFor()
    const answered = p.waitForResponse(r => r.url().endsWith('/rpc/checkout_order')); reply(); await answered; await p.clock.runFor(1000)
    check(`${look}: the next bill and its payment window stay`, await payBox(p).count() > 0)
  })
  await run('practice mode turned off before the shop is known', look, practice, async (p, s) => {
    let reply; s.hold.shop_users = new Promise(ok => { reply = ok }); s.refuse = { pos_test_mode_state: 'refused' }; s.rpc.length = 0 // the first load asked too
    await p.reload(); await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click()
    await bill(p, look); await chargeButton(p, look).click(); await payBox(p).first().waitFor()
    const known = p.waitForResponse(r => r.url().includes('/rest/v1/shop_users')); reply(); await known; await p.waitForTimeout(500)
    check(`${look}: the shop comes late, a real payment is not interrupted`, await ended(p).count() === 0 && await payBox(p).count() > 0 && !s.rpc.some(r => r.fn === 'pos_test_mode_state'), JSON.stringify(s.rpc.map(r => r.fn)))
  })
  await run('late answer after practice mode was turned off', look, practice, async (p, s, x) => {
    let reply; const held = new Promise(ok => { reply = ok })
    await x.context.route(u => u.pathname.endsWith('/rpc/pos_test_mode_state'), async r => { await held; await r.fallback() })
    // the question goes out once the shop is known, which can be after the button is there. From the new page: the first load asks too
    await p.reload({ waitUntil: 'commit' }); await p.waitForRequest(r => r.url().endsWith('/rpc/pos_test_mode_state')); s.refuse = { pos_test_mode_state: 'refused' }
    await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click()
    await bill(p, look); await chargeButton(p, look).click(); await payBox(p).first().waitFor()
    const answered = p.waitForResponse(r => r.url().endsWith('/rpc/pos_test_mode_state')); reply(); await answered; await p.waitForTimeout(500)
    check(`${look}: a real payment is not interrupted`, await ended(p).count() === 0 && await payBox(p).count() > 0)
  })
  await run('practice ended and nobody is clocked in', look, { clockedIn: false, storage: { pos_test_mode: new Date(Date.now() - 6e4).toISOString() } }, async (p, s) => {
    const pad = p.getByRole('button', { name: '5', exact: true }); await pad.waitFor({ timeout: 20000 })
    check(`${look}: no notice under the PIN pad`, await ended(p).count() === 0)
    await p.keyboard.type('1234', { delay: 60 }); await ended(p).waitFor()
    check(`${look}: the keyboard works on the PIN pad`, s.rpc.some(r => r.fn === 'pos_shift_start'))
  })
  await run('a practice customer with an empty bill', look, practice, async (p, s) => {
    await p.clock.install(); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    await (look === 'new' ? p.locator('aside').getByRole('button', { name: 'ลูกค้า', exact: true }) : p.locator('button', { hasText: 'เลือกลูกค้า' })).click()
    await p.getByLabel('เบอร์โทรลูกค้า').fill('02055550001'); await p.keyboard.press('Enter')
    await p.locator('button', { hasText: 'Test Customer' }).first().click(); await p.getByLabel('เบอร์โทรลูกค้า').waitFor({ state: 'detached' })
    await p.clock.fastForward(31 * 60e3)
    await ended(p).getByRole('button', { name: 'เริ่มขายจริง', exact: true }).click(); await ended(p).waitFor({ state: 'detached' })
    await bill(p, look); await chargeButton(p, look).click(); await pay(p); await p.clock.runFor(500); await p.waitForTimeout(300)
    const sale = s.rpc.find(r => r.fn === 'checkout_order')?.args
    check(`${look}: the first real bill has no customer from practice`, !!sale && !sale.p_is_test && !sale.p_customer_id, JSON.stringify(sale))
  })
  await run('an item still being chosen when time runs out', look, practice, async p => {
    await p.clock.install(); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ชาดำเย็น' }).first().click()
    const add = p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ }); await add.waitFor(); await p.clock.fastForward(31 * 60e3)
    await ended(p).getByRole('button', { name: 'เริ่มขายจริง', exact: true }).click(); await ended(p).waitFor({ state: 'detached' })
    check(`${look}: the practice item is not left open for the real bill`, await add.count() === 0)
  })
  await run('Escape while a real bill is being saved', look, {}, async (p, s) => {
    let reply; s.hold.checkout_order = new Promise(ok => { reply = ok })
    const asked = p.waitForRequest(r => r.url().endsWith('/rpc/checkout_order'))
    await bill(p, look); await chargeButton(p, look).click(); await pay(p); await asked; await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    check(`${look}: the payment window stays, so the bill cannot be charged twice`, await payBox(p).count() > 0)
    reply(); await payBox(p).first().waitFor({ state: 'detached' })
    check(`${look}: and it closes with the reply`, sold(s).length === 1)
  })
  await run('no practice mode', look, {}, async (p, s) => {
    await bill(p, look); await chargeButton(p, look).click(); await pay(p); await p.waitForTimeout(500)
    check(`${look}: a normal sale sees no notice`, await ended(p).count() === 0 && JSON.stringify(sold(s)) === '[false]', JSON.stringify(sold(s)))
  })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
