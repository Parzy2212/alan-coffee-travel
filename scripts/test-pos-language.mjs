// A device that never chose a language: the POS opens in Thai, visitors' pages stay English, and the PIN screen lets staff
// choose. Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-language.mjs [http://localhost:3150] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const shown = p => p.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.lang, localStorage.getItem('alan_lang')].join())
const says = (p, text) => p.getByText(text, { exact: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)

for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  const at = `${size.width}x${size.height}`, x = await openPos(browser, APP, { look: 'new', lang: '', size, clockedIn: false }), p = x.page
  try {
    check(`${at}: PIN screen in Thai, nothing stored`, await says(p, 'ยินดีต้อนรับ') && await shown(p) === 'th,th,', await shown(p))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/pin-${at}.png` })
    await p.getByRole('button', { name: 'ລາວ', exact: true }).click()
    check(`${at}: Lao chosen on the PIN screen`, await says(p, 'ຍິນດີຕ້ອນຮັບ') && await shown(p) === 'lo,lo,lo', await shown(p))
    check(`${at}: the buttons are big enough for a finger`, (await p.getByRole('button', { name: 'ລາວ', exact: true }).boundingBox()).height >= 44)
    await p.getByRole('button', { name: 'EN', exact: true }).click()
    for (const k of '1234') await p.keyboard.press(k)
    await p.locator('header').getByRole('button').first().waitFor(); await p.getByRole('button', { name: 'EN', exact: true }).waitFor({ state: 'detached' })
    check(`${at}: digits typed after choosing are still the PIN`, x.state.rpc.some(r => r.fn === 'pos_shift_start' && r.args?.p_pin === '1234'), JSON.stringify(x.state.rpc.map(r => r.fn)))
    await p.reload(); check(`${at}: the choice is kept`, await shown(p) === 'en,en,en', await shown(p))
  } catch (e) { check(`${at}: finished`, false, String(e).slice(0, 300)) }
  check(`${at}: no page errors`, !x.errors.length, x.errors.join())
  if (at === '1366x768') {
    await p.evaluate(() => localStorage.removeItem('alan_lang'))
    await p.goto(APP + '/about'); await p.waitForTimeout(1000); check("visitors' pages stay English", await shown(p) === 'en,en,', await shown(p))
    await p.goto(APP + '/pos'); await p.waitForTimeout(1000); check('back on the POS: Thai', await shown(p) === 'th,th,', await shown(p))
  }
  await x.context.close()
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
