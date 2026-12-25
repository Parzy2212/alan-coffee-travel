// A drink named iced starts as iced; one named both hot and iced is asked about. Made-up menu, no database.
//   node scripts/test-pos-hot-iced-name.mjs [http://localhost:3186]
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3186'
Object.assign(RECIPES[11], { product_name: 'Milk Tea', product_name_th: 'ชานมร้อน/เย็น', product_name_lo: null })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const { page } = await openPos(browser, APP, { look: 'new', size: { width: 1366, height: 768 } })
for (const [name, iced] of [['ชาดำเย็น', true], ['ชานมร้อน/เย็น', false]]) {
  await page.locator('main button', { hasText: name }).first().click()
  const d = page.getByRole('dialog'), pressed = await d.getByRole('button', { name: /^(ร้อน|เย็น)/, pressed: true }).allInnerTexts()
  check(`${name}: ${iced ? 'starts as iced' : 'nothing is chosen for the cashier'}`, iced ? pressed.length === 1 && pressed[0].startsWith('เย็น') : !pressed.length, pressed.join())
  check(`${name}: ${iced ? 'can be added at once' : 'cannot be added before choosing'}`, await d.getByRole('button', { name: 'เลือกร้อนหรือเย็นก่อน' }).count() === (iced ? 0 : 1))
  await page.keyboard.press('Escape'); await d.waitFor({ state: 'hidden' })
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all pass'); process.exit(bad ? 1 : 0)
