// The whole POS screen fails: the cashier sees a page of the shop (not of the travel site) with a way back to
// the bill, also when the bill kept on the device is what makes it fail.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-crash.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const WORDS = { th: ['หน้าขายมีปัญหา', 'เปิดหน้าขายใหม่', 'ล้างบิลบนจอ แล้วเปิดใหม่'], en: ['The POS stopped working', 'Open the POS again', 'Clear the bill on screen and open again'], lo: ['ໜ້າຂາຍມີບັນຫາ', 'ເປີດໜ້າຂາຍໃໝ່', 'ລຶບບິນເທິງຈໍ ແລ້ວເປີດໃໝ່'] }
const kept = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length)

const failing = () => {
  if (sessionStorage.getItem('failed')) return
  const real = Storage.prototype.getItem
  Storage.prototype.getItem = function (k) { if (k !== 'pos_cart') return real.call(this, k); sessionStorage.setItem('failed', '1'); return '[null]' }
}

async function crash(lang, look, size, brokenBill) {
  const name = `${look} ${lang} ${size.width}${brokenBill ? ', broken bill' : ''}`, [title, again, clear] = WORDS[lang]
  const x = await openPos(browser, APP, { look, lang, size }), p = x.page, b = n => p.getByRole('button', { name: n, exact: true })
  try {
    const croissant = p.getByText({ th: 'ครัวซองต์', en: 'Butter Croissant', lo: 'ຄົວຊອງ' }[lang]).first()
    await croissant.click(); await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 1)
    // one unreadable line makes drawing the bill fail, once for the page and for good when it is in the kept bill
    if (brokenBill) await p.evaluate(() => localStorage.setItem('pos_cart', '[null]'))
    else await p.addInitScript(failing)
    await p.reload(); await p.getByRole('alert').getByText(title).waitFor({ timeout: 15000 })
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/crash-${name.replace(/[ ,]+/g, '-')}.png` })
    const t = await p.locator('body').innerText(), a = await p.evaluate(audit)
    check(`${name}: a page of the shop, not the travel site`, !/Attapeu|อัตตะปือ|Destinations|Airbnb/i.test(t) && await p.locator('nav, footer').count() === 0, t.slice(0, 300))
    check(`${name}: readable, 44px buttons, no sideways scroll`, !a.contrast.length && !a.small.length && !a.spill.length && !a.wide && (lang === 'th' || !a.thai.length), JSON.stringify(a))
    check(`${name}: clearing the bill is not offered first`, await b(clear).count() === 0)
    await b(again).click()
    if (brokenBill) {
      await b(clear).waitFor({ timeout: 15000 }); check(`${name}: failed again, the bill is not thrown away unasked`, await kept(p) === 1)
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/crash-again-${look}-${lang}-${size.width}.png` })
      await b(clear).click()
    }
    await croissant.waitFor({ timeout: 15000 })
    check(`${name}: the POS is back, ${brokenBill ? 'with an empty bill' : 'and so is the bill'}`, await p.getByRole('alert').getByText(title).count() === 0 && await kept(p) === (brokenBill ? 0 : 1), String(await kept(p)))
  } catch (e) { check(name, false, `${String(e).slice(0, 300)} | ${(await p.locator('body').innerText()).slice(0, 200)}`) }
  await x.context.close()
}
// payment was pressed and the answer never came: Queue does not have the bill, so the page itself says it is sold
async function unanswered() {
  const x = await openPos(browser, APP, { look: 'new', size: { width: 390, height: 844 } }), p = x.page, [title, again, clear] = WORDS.th
  const failOnce = () => p.evaluate(() => sessionStorage.removeItem('failed'))
  try {
    await p.getByText('ครัวซองต์').first().click(); await p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 1)
    x.state.hang.checkout_order = true
    await p.getByRole('button', { name: /ดูบิล/ }).first().click(); await p.getByRole('button', { name: 'รับเงิน', exact: true }).filter({ visible: true }).first().click()
    const sent = p.waitForRequest(r => r.url().endsWith('/rpc/checkout_order')); await p.getByRole('button', { name: 'พอดี', exact: true }).first().click(); await p.keyboard.press('Enter'); await sent
    await p.addInitScript(failing); await p.reload(); await p.getByRole('alert').getByText(title).waitFor({ timeout: 15000 })
    await p.getByText('รอส่ง 1 ใบ').waitFor({ timeout: 5000 }); check('payment without an answer: the page says the bill is sold and waits to be sent', true)
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/crash-unanswered-payment.png` })
    await p.getByRole('button', { name: again, exact: true }).click(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 15000 })
    check('payment without an answer: the sold bill is not on the screen again', await kept(p) === 0, String(await kept(p)))
    // hours later the same tab fails for another reason
    await p.evaluate(() => sessionStorage.setItem('pos_opened_after_crash', String(Date.now() - 2 * 3600e3))); await failOnce(); await p.reload()
    await p.getByRole('alert').getByText(title).waitFor({ timeout: 15000 })
    check('a new failure hours later: clearing the bill is not offered first', await p.getByRole('button', { name: clear, exact: true }).count() === 0)
  } catch (e) { check('payment without an answer', false, `${String(e).slice(0, 300)} | ${(await p.locator('body').innerText()).slice(0, 300)}`) }
  await x.context.close()
}
const PC = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 }
const jobs = [['th', 'new', PC], ['th', 'classic', PHONE], ['th', 'new', PHONE, true], ['lo', 'classic', PC, true], ['lo', 'new', PHONE], ['en', 'new', PHONE, true]]
// two at a time: every case loads the POS three or four times, and more at once starve each other
await Promise.all([1, 2].map(async () => { for (let j; (j = jobs.shift());) await crash(...j) }))
await unanswered()
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
