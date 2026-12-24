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
  catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 400)) }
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
  await run('reload that cannot confirm practice mode', look, practice, async (p, s) => {
    s.refuse = { pos_test_mode_state: 'no answer' }; await p.reload(); await ended(p).waitFor()
    await ended(p).getByRole('button', { name: 'เริ่มขายจริง', exact: true }).click(); await ended(p).waitFor({ state: 'detached' })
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
  await run('no practice mode', look, {}, async (p, s) => {
    await bill(p, look); await chargeButton(p, look).click(); await pay(p); await p.waitForTimeout(500)
    check(`${look}: a normal sale sees no notice`, await ended(p).count() === 0 && JSON.stringify(sold(s)) === '[false]', JSON.stringify(sold(s)))
  })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
