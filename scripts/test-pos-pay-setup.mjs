// QR, transfer and split are offered only when the shop has a QR or an account; both are kept on the device for offline sales.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-pay-setup.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { openPos } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'msedge' })
const NAMES = { new: { cash: /^เงินสด$/, qr: /^QR โค้ด$/, transfer: /^โอน$/, split: /^จ่ายสองแบบ$/ }, classic: { cash: /💵 เงินสด/, qr: /QR Code/, transfer: /โอนเงิน/, split: /แยกบิล/ } }

async function open(look, opts) {
  const x = await openPos(browser, APP, { look, size: { width: 1366, height: 768 }, ...opts }), p = x.page
  const method = m => p.locator('button', { hasText: NAMES[look][m] }).last()
  const pay = async () => {
    await p.locator(look === 'new' ? 'aside button' : 'button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last().click(); await method('split').waitFor()
  }
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click(); await p.waitForTimeout(400)
  return { ...x, p, method, pay, on: async () => { const r = []; for (const m of ['cash', 'qr', 'transfer', 'split']) if (await method(m).isEnabled()) r.push(m); return r.join() } }
}
const confirm = (p, look) => p.locator('button', { hasText: look === 'new' ? /^(รับเงินแล้ว|เงินเข้าแล้ว)/ : /^(ยืนยันชำระ|เห็นสลิปแล้ว|ยืนยันรับเงิน)/ }).last()

async function run(look) {
  const none = await open(look, { qrNumber: '', banks: [] })
  await none.pay(); await none.p.waitForTimeout(500)
  check(`${look}: nothing set up: only cash`, await none.on() === 'cash', await none.on())
  check(`${look}: nothing set up: says so`, await none.p.getByText('ยังไม่ได้ตั้งค่ารับ QR และโอน').count() === 1)
  if (SHOTS) for (const width of [1366, 390]) { await none.p.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await none.p.waitForTimeout(300); await none.p.screenshot({ path: `${SHOTS}/pay-none-${look}-${width}.png` }) }
  await none.p.setViewportSize({ width: 1366, height: 768 })
  await none.p.evaluate(() => document.activeElement?.blur()); await none.p.keyboard.type('30000'); await confirm(none.p, look).click(); await none.p.waitForTimeout(800)
  check(`${look}: nothing set up: a cash sale goes through`, none.state.orders.length === 1 && none.state.orders[0].payment_method === 'cash')
  await none.context.close()

  const qr = await open(look, { banks: [] })
  await qr.pay(); await qr.p.waitForTimeout(500)
  check(`${look}: only a QR: no transfer`, await qr.on() === 'cash,qr,split', await qr.on())
  await qr.context.close()

  const both = await open(look, {})
  await both.pay(); await both.p.waitForTimeout(500)
  check(`${look}: both set up: all four, no note`, await both.on() === 'cash,qr,transfer,split' && !await both.p.getByRole('note').count(), await both.on())
  await both.p.keyboard.press('Escape'); await both.p.waitForTimeout(400)
  both.state.down = true; await both.context.setOffline(true)
  await both.pay(); await both.method('qr').click(); await both.p.waitForTimeout(400)
  check(`${look}: no internet: the shop QR is still shown`, await both.p.getByText('02000000').first().isVisible())
  await both.method('transfer').click(); await both.p.waitForTimeout(300)
  check(`${look}: no internet: so are the accounts`, await both.p.getByText('Second Bank').isVisible())
  // the owner takes the accounts away: the next answer replaces the copy, a chosen account does not stay chosen
  await both.p.locator('button', { hasText: 'Second Bank' }).click()
  check(`${look}: account chosen: can be confirmed`, await confirm(both.p, look).isEnabled())
  both.settings.payment_banks = '[]'; both.state.down = false; await both.context.setOffline(false); await both.p.locator('button:disabled', { hasText: NAMES[look].transfer }).last().waitFor({ timeout: 12000 }).catch(() => {})
  check(`${look}: account removed by the owner: cannot be confirmed`, await both.method('transfer').isDisabled() && await both.p.locator('button:disabled', { hasText: 'เลือกธนาคารก่อน' }).count() === 1, await both.p.locator('button:disabled').allInnerTexts().then(x => x.join('|')))
  check(`${look}: no page errors`, !both.errors.length, both.errors.join(' | '))
  await both.context.close()

  // this device never got an answer: a printed QR may hang in the shop, so nothing is switched off
  const never = await open(look, { hold: { get_site_settings: new Promise(() => {}) } })
  await never.pay(); await never.p.waitForTimeout(400)
  check(`${look}: not known yet: all four stay open`, await never.on() === 'cash,qr,transfer,split', await never.on())
  never.state.down = true; await never.context.setOffline(true)
  await never.method('transfer').click(); await never.p.waitForTimeout(400)
  if (SHOTS) for (const width of [1366, 390]) { await never.p.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await never.p.waitForTimeout(300); await never.p.screenshot({ path: `${SHOTS}/transfer-never-${look}-${width}.png` }) }
  await never.p.setViewportSize({ width: 1366, height: 768 })
  const ready = await confirm(never.p, look).isEnabled().catch(() => false)
  check(`${look}: not known yet: a transfer can be confirmed, no account to choose is asked`, ready && !await never.p.getByText('เลือกธนาคารก่อน').count(), await never.p.locator('button:disabled').allInnerTexts().then(t => t.join('|')))
  if (ready) await confirm(never.p, look).click()
  await never.p.waitForFunction(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length === 0, null, { timeout: 5000 }).catch(() => {})
  check(`${look}: not known yet: the transfer is kept on this device`, await never.p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length) === 0)
  await never.context.close()
}
await Promise.all(['new', 'classic'].map(l => run(l).catch(e => check(`${l}: finished`, false, String(e).slice(0, 500)))))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
