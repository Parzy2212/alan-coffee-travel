// The menu did not load in time: the POS sells from the copy on the device, says so, and gets the new menu by itself
// as soon as the server answers again: nobody touches "try again", the strips go away and the prices are the latest.
// Needs a production build with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999.   node scripts/test-pos-menu-retry.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
const browser = await launch(), croissant = RECIPES[2], OLD = croissant.price_lak, NEW = 31_000, LATER = 33_000, LAST = 35_000
const strip = p => p.getByText(/ใช้เมนูที่บันทึกไว้ในเครื่อง/)
const seen = (l, state, timeout) => l.first().waitFor({ state, timeout }).then(() => true, () => false)
const cart = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').map(i => i.recipe.price_lak * i.qty).join())

async function slowOnce(x, look) {
  const { page: p, state } = x
  state.hold.recipes = new Promise(() => {}); await p.reload()
  check(`${look}: slow answer: says the saved menu is used`, await seen(strip(p), 'visible', 16000))
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click(); await p.waitForTimeout(300)
  check(`${look}: sells at the saved price until then`, await cart(p) === String(OLD), await cart(p))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${look}-1-saved.png` })
  state.hold.recipes = null
  check(`${look}: the strip goes away by itself`, await seen(strip(p), 'hidden', 14000))
  await p.waitForTimeout(300)
  check(`${look}: the bill has the latest price`, await cart(p) === String(NEW), await cart(p))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${look}-2-latest.png` })
}
// the menu arrives while the customer is paying by QR: the amount on the screen is the one they send
async function whilePaying(x, look) {
  const { page: p, state } = x, item = p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first()
  const pay = p.locator('button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last()
  croissant.price_lak = OLD; await p.reload(); await item.waitFor(); await p.waitForTimeout(800)
  state.hold.recipes = new Promise(() => {}); await p.reload(); await seen(strip(p), 'visible', 16000)
  await pay.click(); await p.getByRole('button', { name: look === 'new' ? 'QR โค้ด' : /QR/ }).first().click()
  croissant.price_lak = NEW; state.hold.recipes = null
  check(`${look}: paying: the new menu arrives`, await seen(strip(p), 'hidden', 14000)); await p.waitForTimeout(500)
  check(`${look}: paying: the bill does not change under the payment`, await cart(p) === String(OLD), await cart(p))
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  check(`${look}: paying: closed, the bill gets the new price`, await cart(p) === String(NEW), await cart(p))
}
// the price changed and this device was not told: the refusal itself fetches the new menu, no reload needed
async function priceRefused(x, look) {
  const { page: p, state } = x, pay = p.locator('button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last()
  croissant.price_lak = LATER; state.refuse = { checkout_order: 'PRICE_CHANGED' }
  await pay.click(); await p.getByRole('button', { name: look === 'new' ? 'QR โค้ด' : /QR/ }).first().click(); await p.keyboard.press('Enter')
  check(`${look}: refused: says the bill is not saved and to close the window`, await seen(p.getByText(/บิลนี้ยังไม่ถูกบันทึก ปิดหน้าต่างนี้/), 'visible', 5000)); await p.waitForTimeout(1500)
  check(`${look}: refused: the open payment keeps its amount`, await cart(p) === String(NEW), await cart(p))
  // the internet drops now: another press must not keep the refused bill on the device
  await p.getByRole('button', { name: look === 'new' ? /^โอน/ : /โอน/ }).first().click(); await p.getByRole('button', { name: look === 'new' ? 'QR โค้ด' : /QR/ }).first().click()
  await p.context().setOffline(true); await p.waitForTimeout(400); await p.keyboard.press('Enter'); await p.waitForTimeout(1200)
  check(`${look}: refused: cannot be confirmed again, by key or button`, await p.locator('button:disabled', { hasText: look === 'new' ? 'เงินเข้าแล้ว' : 'ยืนยันรับเงิน' }).count() === 1 && await seen(p.getByText(/บิลนี้ยังไม่ถูกบันทึก ปิดหน้าต่างนี้/), 'visible', 1000))
  check(`${look}: refused, no internet: not told to take the money as usual`, !await p.getByText('รับเงินได้ตามปกติ').count())
  await p.context().setOffline(false); await p.waitForTimeout(400)
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  check(`${look}: refused: closed, the bill has the new price`, await cart(p) === String(LATER), await cart(p)); state.refuse = null
}
// refused, and the internet goes before the new menu came: closing the window and opening it again must not sell at the refused price
async function refusedThenGone(x, look) {
  const { page: p, state } = x, pay = p.locator('button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last(), done = p.locator('button', { hasText: look === 'new' ? 'เงินเข้าแล้ว' : 'ยืนยันรับเงิน' })
  const open = async () => { await pay.click(); await p.getByRole('button', { name: look === 'new' ? 'QR โค้ด' : /QR/ }).first().click(); await p.waitForTimeout(200) }
  croissant.price_lak = LAST; state.refuse = { checkout_order: 'PRICE_CHANGED' }; state.hold.recipes = new Promise(() => {})
  await open(); await p.keyboard.press('Enter'); await seen(p.getByText(/บิลนี้ยังไม่ถูกบันทึก ปิดหน้าต่างนี้/), 'visible', 5000)
  state.down = true; await p.context().setOffline(true); await p.waitForTimeout(1800); await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await open(); check(`${look}: refused, window opened again without internet: cannot be confirmed, says to wait`, await done.isDisabled() && await seen(p.getByText(/ยังไม่ได้ราคาใหม่/), 'visible', 1000))
  await p.keyboard.press('Enter'); await p.waitForTimeout(1200)
  check(`${look}: refused, no internet: Enter does not keep the bill on the device`, await cart(p) === String(LATER), await cart(p))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${look}-3-refused-offline.png` })
  // the app itself opens again (here from the test server, in the shop from the device), the shop's data does not
  await p.context().setOffline(false); await p.reload(); await seen(strip(p), 'visible', 16000)
  await open(); check(`${look}: refused, page opened again without the server: still cannot be confirmed`, await cart(p) === String(LATER) && await done.isDisabled(), await cart(p))
  await p.keyboard.press('Escape'); state.refuse = null; state.hold.recipes = null; state.down = false
  for (let i = 0; i < 40 && await cart(p) !== String(LAST); i++) await p.waitForTimeout(500)
  check(`${look}: internet back: the bill has the new price`, await cart(p) === String(LAST), await cart(p))
  // the menu and the extra shot price come back each on its own timer; the bill can be paid when both are here
  await p.waitForFunction(() => localStorage.getItem('pos_refused_prices') === 'null', null, { timeout: 30000 })
  await open(); check(`${look}: internet back: can be paid`, await done.isEnabled()); await p.keyboard.press('Escape'); await p.waitForTimeout(500)
}
async function serverAway(x, look) {
  const { page: p, state } = x, coffee = p.getByRole('button', { name: 'Coffee', exact: true })
  state.down = true; await p.reload()
  check(`${look}: server away: menu and shot price strips`, await seen(strip(p), 'visible', 16000) && await seen(p.getByText(/โหลดราคา extra shot ไม่ได้/), 'visible', 25000))
  if (look === 'new') {
    await p.locator('main button', { hasText: 'ชาดำเย็น' }).first().click(); await p.locator('button', { hasText: 'เพิ่มลงบิล' }).click()
    await p.locator('aside').getByRole('button', { name: /^ลบ/ }).last().click(); await p.waitForTimeout(12000)
    check('new: "put back" is still offered after another failed try', await p.getByRole('button', { name: 'เอากลับมา' }).isVisible())
  }
  // the shop is taken from the device 10 s after opening, and only then is its shot price asked for
  check(`${look}: no groups without the server`, !await coffee.count())
  // from "refused at once" to "never answers": that try must end by itself too
  state.hold.categories = state.hold.shops = new Promise(() => {}); state.down = false; await p.waitForTimeout(12000); state.hold.categories = state.hold.shops = null
  check(`${look}: both strips go away by themselves`, await seen(p.getByText(/โหลดเมนูจากระบบไม่ได้|โหลดราคา extra shot ไม่ได้/), 'hidden', 34000))
  check(`${look}: the groups are back`, await seen(coffee, 'visible', 30000))
}
// the menu is saved at the old price first, then it changes on the server
const pages = []
for (const look of ['new', 'classic']) { const x = await openPos(browser, APP, { look }); await x.page.waitForTimeout(800); pages.push([x, look]) }
croissant.price_lak = NEW
for (const step of [slowOnce, whilePaying, priceRefused, refusedThenGone, serverAway]) await Promise.all(pages.map(async ([x, look]) => {
  await step(x, look).catch(e => check(`${look}: finished`, false, String(e).slice(0, 300)))
}))
for (const [x, look] of pages) check(`${look}: no page errors`, !x.errors.length, x.errors.join())
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
