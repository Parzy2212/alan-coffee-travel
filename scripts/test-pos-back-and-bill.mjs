// Finding and keeping the bill: search covers the whole menu, a line just added is in sight, the pay button stays put when the
// discount is opened, Back on a phone closes the window on top, and bills not sent yet can be looked up.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-back-and-bill.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { openPos, RECIPES } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'msedge' })
const PC = { width: 1366, height: 768 }, TABLET = { width: 853, height: 533 }, PHONE = { width: 390, height: 844 }
const line = r => ({ cartKey: `${r.id}-seed`, recipe: { ...r, variants: [], category: null }, qty: 1, customization: '', sweetness: null, extraShots: 0, variantId: null })
const CART = JSON.stringify([RECIPES[1], RECIPES[3], RECIPES[4], RECIPES[6]].map(line))
async function part(name, size, look, steps, opts = {}) {
  const x = await openPos(browser, APP, { look, size, ...opts }), p = x.page
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}-${look}-${size.width}.png` }) }
  try { await steps(p, x, shot, (n, ok, e) => check(`${look} ${size.width}: ${n}`, ok, e)); check(`${look} ${size.width}: ${name}: no page errors`, !x.errors.filter(e => !e.includes('sessionStorage')).length, x.errors.join(' | ')) } // the stub's own script on about:blank
  catch (e) { check(`${look} ${size.width}: ${name}: finished`, false, String(e).slice(0, 1500)) }
  await x.context.close()
}
const inSight = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return [.1, .9].every(k => { const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * k); return el.contains(at) }) }).catch(() => false)
const item = (p, look, name) => p.locator(look === 'new' ? 'main button' : 'button', { hasText: name }).first()
const jobs = []
for (const look of ['new', 'classic']) {
  jobs.push(() => part('search', PC, look, async (p, x, shot, ok) => {
    await p.getByRole('button', { name: look === 'new' ? 'เบเกอรี่' : 'Bakery', exact: true }).or(p.getByRole('button', { name: 'Bakery', exact: true })).first().click(); await p.waitForTimeout(300)
    await p.keyboard.press('/'); await p.keyboard.type('ลาเต้'); await p.waitForTimeout(400); await shot('search')
    ok('a drink is found while the bakery category is open', await item(p, look, 'ลาเต้').isVisible())
  }))
  jobs.push(() => part('back', PHONE, look, async (p, x, shot, ok) => {
    const pay = p.locator('button', { hasText: look === 'new' ? /^รับเงิน/ : /^ชำระเงิน/ }).locator('visible=true').last()
    const cash = p.getByText(look === 'new' ? 'ยอดที่ต้องรับ' : 'รับชำระเงิน').first(), here = () => new URL(p.url()).pathname === '/pos'
    const back = async () => { await p.evaluate(() => { history.back() }); await p.waitForTimeout(700) }
    await item(p, look, 'ครัวซองต์').click(); await p.waitForTimeout(300)
    await item(p, look, 'ลาเต้').click(); await p.waitForTimeout(400)
    // a step added without a tap is one the browser may skip, and the next Back would then leave the till
    await p.evaluate(() => { window.steps = 0; const push = history.pushState.bind(history); history.pushState = (...a) => { window.steps++; return push(...a) } })
    await back()
    ok('Back closes the drink options, the bill stays', here() && await p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart')).length) === 1 && await item(p, look, 'ครัวซองต์').isVisible())
    await back()
    ok('a second Back with no tap between stays on the till', here())
    ok('Back adds no step of its own', await p.evaluate(() => window.steps) === 0, String(await p.evaluate(() => window.steps)))
    if (look === 'new') {
      await p.getByRole('button', { name: /^ดูบิล/ }).click(); await p.locator('aside').waitFor(); await back()
      ok('Back closes the open bill', here() && !await p.locator('aside').isVisible())
    }
    await pay.click(); await cash.waitFor(); await back()
    ok('Back closes the payment window', here() && !await cash.isVisible()); await back()
    ok('Back with items on the bill stays on the till', here())
    await p.evaluate(() => { document.activeElement?.blur() }); await p.keyboard.press('Space'); await p.waitForTimeout(400); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Space'); await p.waitForTimeout(200); await p.keyboard.press('Enter')
    await p.getByRole('alertdialog').waitFor(); await p.getByRole('alertdialog').waitFor({ state: 'detached' })
    await p.evaluate(() => { history.back() }).catch(() => {}); await p.waitForTimeout(1000)
    ok('Back with an empty bill leaves', p.url() === 'about:blank', p.url())
  }))
  jobs.push(() => part('waiting bills', look === 'new' ? PHONE : PC, look, async (p, x, shot, ok) => {
    await item(p, look, 'ครัวซองต์').click(); x.state.down = true; await x.context.setOffline(true)
    await p.locator('button', { hasText: look === 'new' ? /^รับเงิน/ : /^ชำระเงิน/ }).locator('visible=true').last().click(); await p.waitForTimeout(300)
    await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Space'); await p.waitForTimeout(200); await p.keyboard.press('Enter')
    await p.getByRole('alertdialog').waitFor(); await p.getByRole('alertdialog').waitFor({ state: 'detached' }); await p.waitForTimeout(2500); await shot('waiting-bar')
    if (look === 'new') await p.locator('header button', { hasText: 'ไม่มีเน็ต' }).click({ timeout: 3000 }).catch(async () => { ok('the label about the internet can be tapped', false); await p.locator('header button', { hasText: 'คิว' }).first().click() })
    else { await p.locator('button', { hasText: '×' }).or(p.getByRole('button', { name: /dismiss|close/i })).last().click(); await p.locator('button', { hasText: /^คิว/ }).first().click() } // the site's own strip lies over the top bar
    await p.waitForTimeout(500); await shot('waiting-list')
    const list = p.getByRole('region', { name: 'ขายแล้ว ยังอยู่แค่ในเครื่องนี้' })
    ok('the queue window shows the bill: number, amount, items', await list.count() === 1 && /901[\s\S]*28,000[\s\S]*Croissant/.test(await list.innerText()), await list.count() ? JSON.stringify(await list.innerText()) : '')
    x.state.down = false; await x.context.setOffline(false); for (let i = 0; i < 40 && (!x.state.orders.length || await list.count()); i++) await p.waitForTimeout(500)
    ok('sent: it leaves that list', x.state.orders.length === 1 && !await list.count())
  }))
}
for (const size of [PC, TABLET]) jobs.push(() => part('bill', size, 'new', async (p, x, shot, ok) => {
  await item(p, 'new', 'ครัวซองต์').click(); await p.waitForTimeout(500); await shot('added')
  ok('the line just added is in sight', await inSight(p.locator('aside').getByText('ครัวซองต์', { exact: true })))
  await p.locator('aside').getByRole('button', { name: 'ลูกค้า' }).click(); await p.locator('input[inputmode=tel]').fill('02055550001'); await p.keyboard.press('Enter'); await p.getByText('Test Customer').first().click(); await p.waitForTimeout(300)
  await p.locator('aside').getByRole('button', { name: 'ส่วนลด', exact: true }).click(); await p.waitForTimeout(300); await shot('discount')
  ok('discount open: a choice is in sight', await inSight(p.locator('aside button', { hasText: 'บัตรพนักงาน' })))
  ok('discount open: the pay button is in sight', await inSight(p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true })))
  await p.locator('aside button', { hasText: 'ใส่จำนวนเอง' }).click(); await p.getByPlaceholder('จำนวนเงิน').fill('10000'); await p.waitForTimeout(300); await shot('discount-other'); ok('own amount: its box is in sight', await inSight(p.getByPlaceholder('จำนวนเงิน')))
  ok('own amount: the pay button is in sight and the choices are closed', await inSight(p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true })) && !await p.locator('aside button', { hasText: 'ลูกค้าประจำ' }).count())
}, { storage: { pos_cart: CART } }))
jobs.push(() => part('held', PHONE, 'new', async (p, x, shot, ok) => {
  await item(p, 'new', 'ครัวซองต์').click(); await p.getByRole('button', { name: /^ดูบิล/ }).click(); await p.locator('aside').getByRole('button', { name: 'พักบิลนี้ไว้' }).click(); await p.waitForTimeout(300)
  await p.getByRole('dialog').last().locator('input').first().fill('โต๊ะ 4'); await p.getByRole('dialog').last().getByRole('button', { name: /^พักบิล/ }).last().click(); await p.waitForTimeout(800); await shot('held-badge')
  ok('a held bill shows on "more"', /1/.test(await p.getByRole('button', { name: 'เพิ่มเติม' }).or(p.locator('header button[aria-haspopup=dialog]')).first().innerText()))
}))
for (let i = 0; i < jobs.length; i += 3) await Promise.all(jobs.slice(i, i + 3).map(j => j()))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
