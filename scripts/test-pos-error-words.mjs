// What goes wrong on the till is said in the language of the screen: no Thai and no raw browser text on a Lao or English one.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-error-words.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { openPos } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'msedge' })
const W = {
  lo: { item: 'ຄົວຊອງ', orders: /ຄິວ \/ ໃບບິນ/, void: 'ຍົກເລີກບິນ', add: /ເພີ່ມລູກຄ້າໃໝ່/, save: 'ບັນທຶກ', print: /ພິມບິນ/, mine: /[\u0E80-\u0EFF]/ },
  en: { item: 'Butter Croissant', orders: /Queue \/ receipts/, void: 'Cancel bill', add: /Add a new customer/, save: 'Save', print: /Print bill/, mine: /[a-z]/ },
}
// TEST_MODE_OFF and SHIFT_OVERNIGHT open a window of their own instead
const REFUSED = ['menu item not available: x', 'EXTRA_SHOT_NOT_SET', 'employee is not an active employee', 'variant does not belong to item', 'JWT expired', 'NOT_SHOP_STAFF: sign in', 'something unforeseen']

async function run(lang) {
  const w = W[lang]
  const told = async (p, name) => {
    const box = p.locator('[role=alert]:not(#__next-route-announcer__):visible').last() /* Next.js has an empty one of its own */; await box.waitFor({ timeout: 5000 }).catch(() => {})
    const text = await box.innerText().catch(() => '')
    check(`${lang}: ${name}`, w.mine.test(text) && !/[\u0E01-\u0E5B]/.test(text) && !/Failed to fetch|TypeError|TimeoutError/.test(text), JSON.stringify(text.slice(0, 160)))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/words-${lang}-${name.replace(/\W+/g, '-')}.png` })
  }
  const size = { width: 1366, height: 768 }, x = await openPos(browser, APP, { look: 'new', lang, size }), { page: p, state } = x
  const payOn = async p => { await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Space'); await p.locator('input[type=number], [role=dialog]').first().waitFor(); await p.evaluate(() => document.activeElement?.blur()); await p.waitForTimeout(300); await p.keyboard.press('Space'); await p.waitForTimeout(200); await p.keyboard.press('Enter') }
  const pay = () => payOn(p)
  await p.locator('main button', { hasText: w.item }).first().click()
  check(`${lang}: the till opened in this language`, await p.getByRole('button', { name: w.orders }).first().isVisible())
  for (const text of REFUSED) {
    state.refuse = { checkout_order: text }
    await pay(); await told(p, `payment refused, ${text}`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
  }
  state.refuse = null
  await pay(); await p.getByRole('alertdialog').waitFor(); await p.getByRole('alertdialog').waitFor({ state: 'detached' })

  await p.getByRole('button', { name: w.orders }).first().click()
  const row = () => p.getByRole('button', { name: w.void, exact: true }).first()
  if (!await row().isVisible().catch(() => false)) await p.getByRole('tab').last().click().catch(() => {})
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/receipt/i.test(k)) localStorage.removeItem(k) })
  await p.getByRole('button', { name: w.print }).first().click(); await told(p, 'receipt not on this device')
  await row().click()
  const d = p.getByRole('dialog').last(), voidIt = async pin => { await d.locator('input').nth(0).fill('x'); await d.locator('input').nth(1).fill(pin); await d.locator('button[type=submit]').click() }
  await voidIt('9999'); await told(p, 'cancel a bill, wrong manager PIN')
  state.refuse = { void_order_with_approval: 'PIN_LOCKED' }; await voidIt('1234'); await told(p, 'cancel a bill, PIN locked')
  state.refuse = null; state.down = true; await voidIt('1234'); await told(p, 'cancel a bill, no answer'); state.down = false
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(300)

  await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('@')
  const phone = p.locator('input[inputmode=tel]'), find = async () => { await phone.fill('02055550009'); await phone.press('Enter'); await p.waitForTimeout(400) }
  state.refuse = { pos_find_customer: 'LOOKUP_PAUSED wait 42' }; await find(); await told(p, 'customer search paused')
  state.refuse = null; await x.context.setOffline(true); state.down = true; await find(); await told(p, 'customer search, no internet'); state.down = false; await x.context.setOffline(false)
  await p.getByRole('button', { name: w.add }).click(); state.refuse = { crm_upsert_customer: 'CUSTOMER_EXISTS' }
  await p.locator('input[type=tel]').last().fill('02055550001'); await p.locator('[role=dialog] [data-autofocus]').last().fill('A')
  await p.getByRole('dialog').last().getByRole('button', { name: w.save, exact: true }).click(); await told(p, 'customer exists already')
  check(`${lang}: no page errors`, !x.errors.length, x.errors.join(' | ')); await x.context.close()

  const y = await openPos(browser, APP, { look: 'new', lang, size: { width: 1366, height: 768 }, clockedIn: false })
  y.state.refuse = { pos_shift_start: 'PIN_LOCKED' }; await y.page.waitForTimeout(800); await y.page.keyboard.type('1111'); await told(y.page, 'PIN screen, locked')
  y.state.refuse = { pos_shift_start: 'boom' }; await y.page.keyboard.type('1111'); await y.page.waitForTimeout(800); await told(y.page, 'PIN screen, refused')
  await y.context.close()
  const c = await openPos(browser, APP, { look: 'new', lang, size }) // the refused price stays with the bill, so on a till of its own
  c.state.refuse = { checkout_order: 'PRICE_CHANGED' }; await c.page.locator('main button', { hasText: w.item }).first().click(); await payOn(c.page); await told(c.page, 'payment refused, PRICE_CHANGED'); await c.context.close()
  // clocking out, in both looks; the buttons of the classic one are Thai only
  for (const look of ['new', 'classic']) for (const [name, fail] of [
    ['no answer', s => { s.down = true }],
    ['only the saving hangs', s => { s.hang.pos_shift_end = true }],
    ['refused', s => { s.refuse = { pos_shift_end: 'boom' } }],
  ]) {
    const o = await openPos(browser, APP, { look, lang, size }), part = o.page.locator(look === 'new' ? '[role=dialog]' : 'header')
    fail(o.state)
    await o.page.locator('button[title*="พนักงานขาย"]').filter({ visible: true }).first().click()
    await part.getByRole('button', { name: look === 'new' ? { lo: 'ຢືນຢັນ', en: 'Confirm' }[lang] : 'ยืนยัน', exact: true }).click()
    const box = part.getByRole('alert'); await box.waitFor({ timeout: 15000 })
    const text = await box.innerText()
    check(`${lang}: ${look} clock-out, ${name}`, w.mine.test(text) && !/[\u0E01-\u0E5B]|Failed to fetch|TypeError|TimeoutError/.test(text), JSON.stringify(text.slice(0, 200)))
    if (SHOTS) await o.page.screenshot({ path: `${SHOTS}/clock-out-${lang}-${look}-${name.replace(/\W+/g, '-')}.png` })
    await o.context.close()
  }
  const z = await openPos(browser, APP, { look: 'new', lang, size: { width: 1366, height: 768 }, init: () => indexedDB.deleteDatabase('alan-cafe-offline') })
  z.state.down = true; await z.page.reload(); await z.page.waitForTimeout(12000)
  for (const text of await z.page.locator('[role=alert]:visible, [role=status]:visible').allInnerTexts()) check(`${lang}: opened without an answer`, !/[\u0E01-\u0E5B]|Failed to fetch|TypeError/.test(text), JSON.stringify(text.slice(0, 160)))
  await z.context.close()
}
await Promise.all(['lo', 'en'].map(l => run(l).catch(e => check(`${l}: finished`, false, String(e).slice(0, 500)))))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
