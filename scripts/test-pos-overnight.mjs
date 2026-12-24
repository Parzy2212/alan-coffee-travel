// A drawer shift left open since an earlier day: the POS says so before the customer pays, in both looks.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-overnight.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const OLD = { session_id: '00000000-0000-4000-8000-000000000001', opened_at: '2026-01-01T02:00:00Z', opened_by: 'Noy', skipped_by: null }
const warn = p => p.getByRole('dialog', { name: 'ปิดกะเก่าก่อนขาย' })
// the exact-amount button exists only in the payment window, and has the same words in both looks
const payBox = p => p.getByRole('button', { name: 'พอดี', exact: true })
const sales = s => s.rpc.filter(r => r.fn === 'checkout_order').length

async function bill(p, look) {
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click()
  const add = p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ })
  if (await add.waitFor({ timeout: 1500 }).then(() => true, () => false)) await add.click()
}
const charge = (p, look) => look === 'new'
  ? p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click()
  : p.locator('button', { hasText: /^ชำระเงิน/ }).click()

async function run(browser, name, look, opts, steps) {
  const x = await openPos(browser, APP, { look, ...opts })
  try { await steps(x.page, x.state); check(`${look}: ${name}, no page errors`, !x.errors.length, x.errors.join()) }
  catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 400)) }
  await x.context.close()
}

const browser = await launch()
await Promise.all(['new', 'classic'].map(async look => {
  await run(browser, 'shift left open', look, { overnight: OLD }, async (p, s) => {
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    check(`${look}: warned before the payment window`, await payBox(p).count() === 0 && (await warn(p).innerText()).includes('Noy'))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/overnight-${look}.png` })
    await warn(p).locator('input').fill('9999'); await p.keyboard.press('Enter')
    await warn(p).getByRole('alert').waitFor()
    check(`${look}: a wrong PIN does not open the payment`, await payBox(p).count() === 0 && sales(s) === 0)
    await warn(p).locator('input').fill('1234'); await p.keyboard.press('Enter')
    await warn(p).waitFor({ state: 'detached' })
    await payBox(p).first().waitFor()
    check(`${look}: a manager PIN leads straight to the payment`, s.rpc.filter(r => r.fn === 'cash_overnight_skip').length === 2)
  })
  await run(browser, 'close the shift from the warning', look, { overnight: OLD }, async (p, s) => {
    await bill(p, look); await charge(p, look); await warn(p).getByRole('button', { name: 'นับเงินและปิดกะ' }).click()
    await warn(p).waitFor({ state: 'detached' })
    check(`${look}: the warning leads to the drawer, nothing sold`, sales(s) === 0)
  })
  await run(browser, 'known shift, then no internet', look, { overnight: OLD }, async (p, s) => {
    await p.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('pos_overnight_')))
    s.down = true; await bill(p, look); await charge(p, look); await warn(p).waitFor()
    check(`${look}: no offline sale past an open shift`, await payBox(p).count() === 0)
  })
  for (const [name, opts] of [['no old shift', {}], ['already let pass today', { overnight: { ...OLD, skipped_by: 'Manager' } }], ['practice mode', { overnight: OLD, storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } }]])
    await run(browser, name, look, opts, async p => {
      await bill(p, look); await charge(p, look); await payBox(p).first().waitFor()
      check(`${look}: ${name}: payment opens at once`, await warn(p).count() === 0)
    })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
