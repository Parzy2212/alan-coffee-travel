// Taking money: the change stays on the screen until "New bill"; a transfer is asked to be checked, also without internet
// and also as part of a bill paid in two ways, where the shop QR and accounts are shown with the amount to transfer.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-take-money.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { openPos } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'msedge' })
const M = { new: { cash: /^เงินสด$/, qr: /^QR โค้ด$/, transfer: /^โอน$/, split: /^จ่ายสองแบบ$/ }, classic: { cash: /💵 เงินสด/, qr: /QR Code/, transfer: /โอนเงิน/, split: /แยกบิล/ } }

async function open(look, opts = {}) {
  const x = await openPos(browser, APP, { look, size: { width: 1366, height: 768 }, ...opts }), p = x.page
  const method = m => p.locator('button', { hasText: M[look][m] }).last()
  const pay = async () => {
    await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click(); await p.waitForTimeout(400)
    await p.locator(look === 'new' ? 'aside button' : 'button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last().click(); await method('split').waitFor()
    await p.evaluate(() => document.activeElement?.blur())
  }
  const confirm = () => p.locator('button', { hasText: look === 'new' ? /^(รับเงินแล้ว|เงินเข้าแล้ว)/ : /^(ยืนยันชำระ|เห็นสลิปแล้ว|ยืนยันรับเงิน)/ }).last().click()
  const shot = async n => { if (SHOTS) for (const width of [1366, 390]) { await p.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await p.waitForTimeout(300); await p.screenshot({ path: `${SHOTS}/${n}-${look}-${width}.png` }) } await p.setViewportSize({ width: 1366, height: 768 }) }
  return { ...x, p, method, pay, confirm, shot, done: p.getByRole('alertdialog') }
}

async function run(look) {
  const a = await open(look)
  await a.pay(); await a.p.keyboard.type('50000'); await a.confirm(); await a.done.waitFor()
  await a.shot('change'); await a.p.waitForTimeout(5000)
  check(`${look}: the change is still there after 5 seconds`, await a.done.isVisible() && (await a.done.innerText()).includes('22,000'))
  if (await a.done.isVisible()) await a.done.getByRole('button', { name: /บิลใหม่|ออเดอร์ใหม่/ }).click()
  await a.done.waitFor({ state: 'detached' }); check(`${look}: "New bill" closes it`, true)
  await a.pay(); await a.p.keyboard.press('Space'); await a.confirm(); await a.done.waitFor()
  check(`${look}: no change to give: goes on by itself`, await a.done.waitFor({ state: 'detached', timeout: 7000 }).then(() => true, () => false))

  await a.pay(); await a.method('split').click()
  const boxes = a.p.locator('input[type=number]')
  await boxes.nth(0).fill('10000')
  check(`${look}: two ways, nothing transferred yet: no QR`, !await a.p.getByText('02000000').count())
  await boxes.nth(1).fill('18000'); await a.p.waitForTimeout(300)
  check(`${look}: two ways: the shop QR and the accounts are shown`, await a.p.getByText('02000000').first().isVisible().catch(() => false) && await a.p.getByText('Second Bank').count() === 1)
  check(`${look}: two ways: asks to check that 18,000 arrived`, await a.p.getByText(/18,000.*ดูว่าเงินเข้าก่อนกดยืนยัน/).count() === 1)
  await a.shot('two-ways')
  if (await a.p.getByText('Second Bank').count()) await a.p.locator('button', { hasText: 'Second Bank' }).click()
  await a.confirm(); await a.done.waitFor()
  const sent = a.state.rpc.filter(r => r.fn === 'checkout_order').at(-1).args
  check(`${look}: two ways: the bill says which account`, sent.p_payment_method === 'split' && sent.p_split_transfer === 18000 && /Second Bank 000-333-444/.test(sent.p_staff_note ?? ''), JSON.stringify(sent.p_staff_note))
  check(`${look}: no page errors`, !a.errors.length, a.errors.join(' | '))
  await a.context.close()

  const n = await open(look)
  await n.pay()
  const scan = n.p.getByText('ให้ลูกค้าสแกน แล้วดูว่าเงินเข้าก่อนกดยืนยัน'), transfer = n.p.getByText('ให้ลูกค้าโอนเข้าบัญชีนี้ แล้วดูว่าเงินเข้าก่อนกดยืนยัน')
  await n.method('qr').click(); await n.p.waitForTimeout(300)
  check(`${look}: QR: says to check that the money arrived`, await scan.count() === 1)
  await n.method('transfer').click(); await n.p.waitForTimeout(300)
  check(`${look}: transfer: says to check that the money arrived`, await transfer.count() === 1)
  await n.shot('transfer')
  await n.p.locator('button', { hasText: M[look].cash }).last().click()
  n.state.down = true; await n.context.setOffline(true); await n.p.waitForTimeout(2500)
  const usual = n.p.getByText('รับเงินได้ตามปกติ'), check1 = n.p.getByText(/ไม่มีเน็ต.*เงินเข้า/)
  if (look === 'new') check('no internet, cash: take money as usual', await usual.count() === 1)
  check(`${look}: no internet, cash: nothing about the bank`, await check1.count() === 0)
  for (const m of ['qr', 'transfer']) {
    await n.method(m).click(); await n.p.waitForTimeout(200)
    check(`${look}: no internet, ${m}: says to check the money, not "as usual"`, await usual.count() === 0 && await check1.count() === 1 && await (m === 'qr' ? scan : transfer).count() === 1)
    await n.shot(`no-net-${m}`)
  }
  await n.method('split').click(); await n.p.locator('input[type=number]').nth(1).fill('18000')
  check(`${look}: no internet, two ways: says to check the money`, await usual.count() === 0 && await check1.count() === 1)
  await n.context.close()
}
await Promise.all(['new', 'classic'].map(l => run(l).catch(e => check(`${l}: finished`, false, String(e).slice(0, 500)))))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
