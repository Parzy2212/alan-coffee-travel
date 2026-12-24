// The menu did not load in time: the POS sells from the copy on the device, says so, and gets the new menu by itself
// as soon as the server answers again: nobody touches "try again", the strips go away and the prices are the latest.
// Needs a production build with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999.   node scripts/test-pos-menu-retry.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
const browser = await launch(), croissant = RECIPES[2], OLD = croissant.price_lak, NEW = 31_000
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
async function serverAway(x, look) {
  const { page: p, state } = x, coffee = p.getByRole('button', { name: 'Coffee', exact: true })
  state.down = true; await p.reload()
  check(`${look}: server away: menu and shot price strips`, await seen(strip(p), 'visible', 16000) && await seen(p.getByText(/โหลดราคา extra shot ไม่ได้/), 'visible', 25000))
  // the shop is taken from the device 10 s after opening, and only then is its shot price asked for
  check(`${look}: no groups without the server`, !await coffee.count())
  state.down = false
  check(`${look}: both strips go away by themselves`, await seen(p.getByText(/โหลดเมนูจากระบบไม่ได้|โหลดราคา extra shot ไม่ได้/), 'hidden', 24000))
  check(`${look}: the groups are back`, await seen(coffee, 'visible', 12000))
}
// the menu is saved at the old price first, then it changes on the server
const pages = []
for (const look of ['new', 'classic']) { const x = await openPos(browser, APP, { look }); await x.page.waitForTimeout(800); pages.push([x, look]) }
croissant.price_lak = NEW
await Promise.all(pages.map(async ([x, look]) => {
  await slowOnce(x, look).then(() => serverAway(x, look)).catch(e => check(`${look}: finished`, false, String(e).slice(0, 300)))
  check(`${look}: no page errors`, !x.errors.length, x.errors.join())
}))
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
