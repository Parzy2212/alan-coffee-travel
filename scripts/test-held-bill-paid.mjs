// A held bill with a discount or a member, brought back and paid: the amount on the screen is the amount the database saves.
// Runs on a LOCAL copy with migration 134 only, see scripts/local-copy-browser.mjs for the setup. It sells on that copy.
//   node scripts/test-held-bill-paid.mjs [http://localhost:3150] [shotsDir]
// Copy needs: ceo-cashier@local.test with PIN 1357, loyalty at 5% gold / 10% platinum.
import { mkdirSync } from 'node:fs'
import { launch, openContext, rpcAs, jwt, STUB } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], API = process.env.COPY_API ?? 'http://localhost:3212'
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const SHOP = '9afdd9eb-728d-4e36-8077-492c92dbef30', CASHIER = { id: 'ce000000-0000-0000-0000-00000000000c', email: 'ceo-cashier@local.test' }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const admin = async (method, path, body) => { // the copy's own admin, signed with the copy's made-up secret
  const r = await fetch(`${API}/${path}`, { method, headers: { authorization: `Bearer ${jwt({ role: 'service_role' })}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: body && JSON.stringify(body) })
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
  return r.json()
}
const digits = async (p, s) => { for (const d of s) await p.getByRole('button', { name: d, exact: true }).last().click() }
const amount = s => Number(s.match(/[\d,]{4,}/)?.[0].replaceAll(',', ''))
const LOOKS = {
  classic: { add: /เพิ่มลงตะกร้า/, pay: /^ยืนยันชำระ/, hold: /พักออเดอร์$/, list: /^📋 พัก/, phone: p => p.getByPlaceholder(/เบอร์/).first(), promo: /โปรโมชัน|โปรโมชั่น/,
    save: async (p, name) => { const box = p.getByPlaceholder('(ไม่บังคับ)'); await box.fill(name); await p.locator('button', { hasText: /^พักออเดอร์$/ }).last().click(); await box.waitFor({ state: 'detached' }) },
    total: async p => amount(await p.locator('button', { hasText: /ชำระเงิน/ }).first().innerText()) },
  new: { add: /เพิ่มลงบิล/, pay: /^รับเงินแล้ว/, hold: /^พักบิลนี้ไว้$/, list: /^เรียกบิลที่พักไว้/, phone: p => p.getByLabel('เบอร์โทรลูกค้า'), promo: /โปรโมชัน|โปรโมชั่น/,
    save: async (p, name) => { const d = p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }); await d.getByLabel('ชื่อลูกค้า').fill(name); await d.getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click(); await d.waitFor({ state: 'detached' }) },
    total: async p => amount(await p.locator('aside b').last().innerText()) },
}
const browser = await launch()
{ const s = await rpcAs(CASHIER, 'cash_session_state', { p_shop_id: SHOP })
  if (!s.body.session) { const o = await rpcAs(CASHIER, 'cash_session_open', { p_shop_id: SHOP, p_pin: '1357', p_opening_cash: s.body.carried_over ?? 0, p_reason: null }); if (o.status !== 200 || o.body.ok === false) throw new Error('open session: ' + JSON.stringify(o)) } }

// before -> now: the member's level when the bill is held and when it is brought back
async function sell(look, what, { before, now, promo, percent }) {
  const L = LOOKS[look], name = `${look}: ${what}`, phone = `0209${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
  const member = before && (await admin('POST', 'customers', { shop_id: SHOP, name: 'Paid Test', phone, vip_tier: before }))[0]
  const { context, page, errors, leaks } = await openContext(browser, { signedIn: CASHIER, storage: { alan_lang: 'th', pos_look: look, pos_auto_print: 'false' } }); page.setDefaultTimeout(12000)
  try {
    await page.goto(APP + '/pos'); await page.getByText('ลืม PIN').first().waitFor({ timeout: 20000 })
    const probe = await page.evaluate(u => fetch(u).then(r => r.status), `http://${STUB}/rest/v1/categories?select=id&limit=1`)
    if (probe !== 200) throw new Error('probe was not answered by the local copy: ' + probe)
    await digits(page, '1357'); await page.getByRole('button', { name: 'เปิด/ปิดกะ' }).waitFor()
    await page.getByRole('button', { name: /Americano/ }).click(); await page.getByRole('button', { name: /เย็น$/ }).click(); await page.getByRole('button', { name: L.add }).click()
    await page.waitForTimeout(400); const full = await L.total(page)
    if (member) { await page.keyboard.press('@'); await L.phone(page).fill(phone); await page.keyboard.press('Enter'); await page.locator('button', { hasText: 'Paid Test' }).last().click(); await L.phone(page).waitFor({ state: 'detached' }) }
    if (promo) { if (look === 'new') await page.getByRole('button', { name: 'ส่วนลด', exact: true }).click(); await page.locator('button', { hasText: L.promo }).first().click() }
    await page.waitForTimeout(400); const held = await L.total(page)
    check(`${name}: held for less than the full price`, held < full, `${full} -> ${held}`)
    const label = `Paid ${phone}`; await page.locator('button', { hasText: L.hold }).first().click(); await L.save(page, label)
    if (now) await admin('PATCH', `customers?id=eq.${member.id}`, { vip_tier: now })
    await page.locator('button', { hasText: L.list }).first().click(); await page.getByText(label).waitFor()
    // its own bill: the other look holds bills in the same shop at the same time
    await page.getByText(label).locator('xpath=ancestor::*[.//button[contains(., "เรียกคืน")]][1]').locator('button', { hasText: 'เรียกคืน' }).click()
    await page.getByRole('button', { name: /ชำระเงิน|รับเงิน/ }).first().waitFor()
    const want = Math.floor(full * (100 - percent) / 100 / 1000) * 1000, until = Date.now() + 8000; let shown
    do { await page.waitForTimeout(100); shown = await L.total(page) } while (shown !== want && Date.now() < until)
    check(`${name}: back at the price of now`, shown === want, `${shown}, expected ${want}`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/paid-${what.replace(/\W+/g, '-')}-${look}.png` })
    await page.getByRole('button', { name: /ชำระเงิน|รับเงิน/ }).first().click(); await page.getByRole('button', { name: 'พอดี', exact: true }).click()
    const since = new Date(Date.now() - 60000).toISOString(), paid = page.waitForResponse(r => r.url().endsWith('/rpc/checkout_order'))
    await page.getByRole('button', { name: L.pay }).click(); const answer = await (await paid).json()
    const [order] = answer.order_id ? await admin('GET', `orders?id=eq.${answer.order_id}&created_at=gte.${since}&select=total_lak,discount_lak,customer_id,status`) : []
    check(`${name}: the database saved the amount on the screen`, Number(order?.total_lak) === shown && Number(order.discount_lak) === full - shown && order.customer_id === (member?.id ?? null), JSON.stringify(order ?? answer))
    check(`${name}: no page errors, nothing left the copy`, !errors.length && !leaks.length, [...errors, ...leaks].join().slice(0, 300))
  } catch (e) { check(name, false, String(e).slice(0, 500)); if (SHOTS) await page.screenshot({ path: `${SHOTS}/fail-${look}.png` }) }
  await context.close()
}
await Promise.all(['new', 'classic'].map(async look => {
  await sell(look, 'a 10 percent discount', { promo: true, percent: 10 })
  await sell(look, 'gold stays gold', { before: 'gold', percent: 5 })
  await sell(look, 'gold becomes platinum', { before: 'gold', now: 'platinum', percent: 10 })
  await sell(look, 'platinum becomes regular', { before: 'platinum', now: 'regular', percent: 0 })
}))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
