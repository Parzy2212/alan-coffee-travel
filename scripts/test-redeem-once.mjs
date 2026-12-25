// Redeeming points when the answer gets lost: pressing again sends the same request id, so the points are taken once (136).
// Every answer is made up here, no database: `taken` does what crm_redeem_points_once does with an id.
// The page is hidden from the menu (lib/app-nav.ts), so build with 'customers' added to CAFE_TABS to run this.
//   COPY_JWT_SECRET=any-long-text node scripts/test-redeem-once.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const SHOP = '00000000-0000-4000-8000-0000000000a1', USER = '00000000-0000-4000-8000-0000000000b1'
const SUM = { net: 0, gross: 0, discount: 0, bills: 0, items: 0, profit: 0, items_without_cost: 0, net_with_cost: 0 }
const browser = await launch()
async function run(name, width, steps) {
  const customer = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Test Customer', phone: '02055550001', loyalty_points: 1000, lifetime_spend_lak: 0, visit_count: 1, vip_tier: 'regular', tags: [], birthday: null, last_visit: null, created_at: new Date().toISOString() }
  const s = { customer, sent: [], taken: new Map(), lose: 0 }
  const redeem = a => {
    const before = a.p_request_id && s.taken.get(a.p_request_id)
    if (before && before !== a.p_points) return { status: 400, body: { code: '22023', message: 'REQUEST_ID_USED: this id belongs to another redemption' } }
    if (!before) { customer.loyalty_points -= a.p_points; if (a.p_request_id) s.taken.set(a.p_request_id, a.p_points) }
    return { status: 200, body: customer.loyalty_points }
  }
  const intercept = (u, q) => {
    if (!u.pathname.startsWith('/rest/v1/')) return
    const t = u.pathname.replace('/rest/v1/', '')
    if (t === 'shop_users') return { status: 200, body: [{ shop_id: SHOP, role: 'owner', active: true, email: 'x@local.test', user_id: USER }] }
    if (t === 'rpc/crm_list_customers') return { status: 200, body: [{ ...customer }] }
    if (t.startsWith('rpc/crm_redeem_points')) { const a = q.postDataJSON(); s.sent.push(t); const r = redeem(a); return s.lose-- > 0 ? { status: 503, body: { message: 'the answer got lost' } } : r }
    // the dashboard opens first and needs whole answers
    if (t === 'rpc/sales_summary') return { status: 200, body: { ...SUM, days: [{ day: q.postDataJSON().p_to, ...SUM }], menus: [] } }
    if (t === 'rpc/get_queue_performance') return { status: 200, body: { peak_hour: 9, orders_per_hour: 1 } }
    if (t === 'rpc/get_stock_value') return { status: 200, body: { total_value: 0, low_count: 0, top_used: [] } }
    return { status: 200, body: [] }
  }
  const x = await openContext(browser, { size: { width, height: 844 }, signedIn: { id: USER, email: 'x@local.test' }, intercept }), p = x.page; p.setDefaultTimeout(8000)
  const open = async pts => { await p.getByRole('button', { name: /แลก/ }).first().click(); await p.getByPlaceholder('100', { exact: true }).fill(String(pts)) }
  const yes = () => p.getByRole('button', { name: 'ยืนยันการแลก' }).click(), gone = () => p.getByRole('button', { name: 'ยืนยันการแลก' }).waitFor({ state: 'detached' })
  try { await p.goto(APP + '/cafe?tab=customers', { timeout: 30000 }); await p.getByText('Test Customer').first().waitFor({ timeout: 20000 }); await steps(p, s, { open, yes, gone }) }
  catch (e) { check(name, false, String(e).slice(0, 400)) }
  await x.context.close()
}
for (const width of [390, 1366]) {
  await run(`${width}: the answer got lost`, width, async (p, s, u) => {
    s.lose = 1; await u.open(300); await u.yes(); await p.waitForTimeout(800)
    check(`${width}: says it is not known, and that pressing again is safe`, await p.getByText('ยังไม่รู้ว่าหักแต้มแล้วหรือยัง').count() === 1)
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/lost-${width}.png` })
    await u.yes(); await u.gone(); check(`${width}: pressed again: the points are taken once`, s.customer.loyalty_points === 700 && s.sent.join() === 'rpc/crm_redeem_points_once,rpc/crm_redeem_points_once', `${s.customer.loyalty_points} left`)
    await u.open(300); await u.yes(); await u.gone(); check(`${width}: the same amount later is a redemption of its own`, s.customer.loyalty_points === 400, `${s.customer.loyalty_points} left`)
  })
  await run(`${width}: another amount after a lost answer`, width, async (p, s, u) => {
    s.lose = 1; await u.open(300); await u.yes(); await p.waitForTimeout(800); await p.getByPlaceholder('100', { exact: true }).fill('500'); await u.yes()
    await p.getByText('ครั้งก่อนหักแต้มไปแล้ว').waitFor(); check(`${width}: is refused, with what to do`, s.customer.loyalty_points === 700, `${s.customer.loyalty_points} left`)
    await p.getByRole('button', { name: 'ยกเลิก', exact: true }).click(); await p.waitForTimeout(600); check(`${width}: closing shows the points as they are now`, /700/.test(await p.locator('body').innerText()))
  })
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
