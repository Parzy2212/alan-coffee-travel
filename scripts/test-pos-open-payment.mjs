// While the payment window is open nothing may change what the customer pays or take the bill away: member rates and the
// rounding step that arrive late wait until it closes, and Ctrl+H (hold) and Ctrl+L (held bills) do nothing.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-open-payment.mjs [http://localhost:3150]
import { launch, openPos, SHOP } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150'
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
// 3 croissants, 84,000. Kept on this device: gold 10 %, rounded to 5,000. On the server: gold 5 %, rounded to 1,000
const SHOP_COPY = { discount_round_step: 5000 }, RATES = JSON.stringify({ enabled: true, gold_discount_percent: 10, platinum_discount_percent: 20 })

await Promise.all(['new', 'classic'].map(async look => {
  let answer; const late = new Promise(ok => { answer = ok })
  const x = await openPos(browser, APP, { look, hold: { loyalty_settings: late, get_site_settings: late }, storage: { pos_site_settings_cache: JSON.stringify(SHOP_COPY),
    [`pos_loyalty:${SHOP}`]: RATES } }), { page: p, state } = x
  const is = look === 'new', sold = () => state.rpc.filter(r => r.fn === 'checkout_order')
  const pay = p.locator('button', { hasText: is ? /^รับเงิน$/ : /^ชำระเงิน/ }).last()
  const open = async () => { await pay.click(); await p.getByRole('button', { name: is ? 'QR โค้ด' : /QR/ }).first().click(); await p.waitForTimeout(300) }
  const amounts = async () => (await p.locator('body').innerText()).match(/\d{2,3},\d{3}/g).join(' ')
  try {
    for (let i = 0; i < 3; i++) await p.keyboard.press('3')
    await p.keyboard.press('@'); await (is ? p.getByLabel('เบอร์โทรลูกค้า') : p.getByPlaceholder(/เบอร์/)).first().fill('02055550001'); await p.getByRole('button', { name: 'ค้นหา' }).click()
    await p.getByText('Test Customer').first().click(); await p.waitForTimeout(500)
    await open(); const before = await amounts()
    answer(); await p.waitForTimeout(2500)
    check(`${look}: late member rates and rounding do not change an open payment`, await amounts() === before, `${before} -> ${await amounts()}`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(500); await open(); const after = await amounts()
    check(`${look}: closed and opened again: the latest rates`, after !== before, after)
    // the answer to the sale is on its way
    let reply; state.hold.checkout_order = new Promise(ok => { reply = ok })
    await p.keyboard.press('Enter'); await p.waitForTimeout(500)
    await p.keyboard.press('Control+h'); await p.keyboard.press('Control+l'); await p.waitForTimeout(700)
    check(`${look}: Ctrl+H and Ctrl+L open nothing while the bill is being saved`, await p.getByLabel('โต๊ะ / ห้อง').count() + await p.getByPlaceholder(/เช่น A1|ค้นหาชื่อ/).count() + await p.getByRole('dialog', { name: /พัก/ }).count() === 0)
    reply(); await p.getByRole('button', { name: 'บิลใหม่' }).or(p.getByText(/ขายใหม่|ออเดอร์ใหม่/)).first().waitFor()
    check(`${look}: sold once, at the amount shown`, sold().length === 1 && after.includes(sold()[0].args.p_expected_total.toLocaleString('en-US')), JSON.stringify(sold().map(s => s.args.p_expected_total)) + ' ' + after)
    check(`${look}: nothing held`, !state.writes.some(w => w.insert))
  } catch (e) { check(`${look}: finished`, false, String(e).slice(0, 400)); await p.screenshot({ path: `.shots-tmp/open-payment-${look}.png` }) }
  check(`${look}: no page errors`, !x.errors.length, x.errors.join())
  await x.context.close()
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
