// Items 26 (cost 0 is not a 100% margin), 29 (install banner stays off /cafe) and 30 (browser tab name per page).
// LOCAL copy only, see scripts/local-copy-browser.mjs. The copy's Americano recipe uses an ingredient without a price.
//   node scripts/test-small-items.mjs [http://localhost:3150] [shotsDir]
// HIDDEN=1 also checks the menu cost tab; the app must then be built with 'recipe-cost' added to CAFE_TABS.
import { mkdirSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], PRE = process.argv[4] ?? ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const OWNER = { id: 'ce000000-0000-0000-0000-00000000000a', email: 'ceo-owner@local.test' }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await launch(), x = await openContext(browser, { signedIn: OWNER, users: {}, size: { width: 1912, height: 1000 } }), { page } = x
const text = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')
const shot = n => SHOTS && page.screenshot({ path: `${SHOTS}/${PRE}${n}.png` })
const banner = (p = page) => p.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => {}; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e) })
for (const [path, title] of [['/cafe', 'ภาพรวมวันนี้'], ['/cafe?tab=menu', 'เมนู'], ['/cafe?tab=stock', 'วัตถุดิบ'], ['/cafe?tab=settings', 'ตั้งค่าร้าน']]) {
  await page.goto(APP + path); await page.waitForTimeout(2500); const t = await page.title(); check(`30 ${path} tab name`, t === `${title} — Alan Cafe OS`, t) }
await page.getByRole('button', { name: /หมวดหมู่/ }).or(page.getByRole('link', { name: /หมวดหมู่/ })).first().click(); await page.waitForTimeout(800); check('30 name follows a click in the menu', (await page.title()).startsWith('หมวดหมู่'), await page.title())
await page.goto(APP + '/cafe?tab=menu'); await page.getByText('บันทึก extra shot').waitFor(); await page.waitForTimeout(1000); await banner(); await page.waitForTimeout(500)
check('29 install banner stays away on /cafe', !await page.getByRole('button', { name: /install/i }).count())
let t = await text(); check('26 menu card: no 100% margin, says there is no cost', t.includes('ยังไม่มีต้นทุน') && !/MARGIN 100%/i.test(t), t.match(/MARGIN.{0,30}/i)?.[0]); await shot('menu-1912')
{ const y = await openContext(browser), p = y.page // its own window: that page asks for a map from outside, which is blocked here
  await p.goto(APP + '/destinations'); await p.waitForTimeout(1500); await banner(p); await p.waitForTimeout(500); check('29 the banner still shows on the travel pages', await p.getByRole('button', { name: /install/i }).count() > 0); await y.context.close() }
if (process.env.HIDDEN) { await page.goto(APP + '/cafe?tab=recipe-cost'); await page.getByRole('button', { name: 'ราคา & Margin' }).click(); await page.getByText('ตั้งค่า Margin').waitFor(); await page.waitForTimeout(1000); t = await text()
  check('26 price list: menu without cost is listed as such, not "✓ ดี"', t.includes('ยังไม่มีราคาทุน (คิดต้นทุนไม่ได้)') && !t.includes('✓ ดี') && t.includes('ยังไม่มีเมนูที่คิดต้นทุนได้') && !t.includes('100.0%'), t.match(/\d+ รายการมีวัตถุดิบ.{0,60}/)?.[0]); await shot('price-list') }
// the settings page embeds a Google map; it is blocked here, and the harness's own start script fails inside that empty frame
x.leaks = x.leaks.filter(u => !u.startsWith('https://maps.google.com/')); x.errors = x.errors.filter(e => !e.includes("'sessionStorage' property from 'Window'"))
check('nothing else tried to leave the machine', !x.leaks.filter(u => !u.includes('/storage/v1/object/public/')).length, x.leaks.join().slice(0, 200)); check('no page errors', !x.errors.length, x.errors.join().slice(0, 200))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
