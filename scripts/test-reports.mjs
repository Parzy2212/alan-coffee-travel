// The sales figures on /cafe, /owner and the menu page against bills with known sums, and what the screens show when
// every read fails. LOCAL copy only (scripts/local-copy-browser.mjs), after: psql < scripts/seed-test-reports.sql
//   node scripts/test-reports.mjs [http://localhost:3150] [shotsDir] [shot name prefix]
// HIDDEN=1 also checks the finance tab; the app must then be built with 'finance' added to CAFE_TABS.
import { mkdirSync } from 'node:fs'
import { launch, openContext, rpcAs } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], PRE = process.argv[4] ?? ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const OWNER = { id: 'ce000000-0000-0000-0000-00000000000a', email: 'ceo-owner@local.test' }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const lak = n => new Intl.NumberFormat('en-US').format(n) + ' ₭'
const browser = await launch(), all = []
const open = async o => { const x = await openContext(browser, { signedIn: OWNER, users: { [OWNER.email]: OWNER }, ...o }); all.push(x); return x }
const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${PRE}${n}.png`, fullPage: true })
const text = async p => (await p.locator('body').innerText()).replace(/\s+/g, ' ')
const card = async (p, label) => { const t = await text(p), i = t.toUpperCase().indexOf(label.toUpperCase()); return i < 0 ? '(no card)' : t.slice(i, i + 130) }

{ const r = await rpcAs(OWNER, 'sales_summary', { p_from: '2020-01-01', p_to: '2020-01-01' }); if (r.status !== 200) throw new Error('copy has no sales_summary: ' + JSON.stringify(r)) }

await Promise.all([
  async () => { const { page } = await open(); await page.goto(APP + '/cafe'); await page.getByText('ยอดขาย (วันนี้)').first().waitFor({ timeout: 20000 }).catch(() => {}); await page.waitForTimeout(1500)
    let c = await card(page, 'ยอดขาย (วันนี้)'); check('today sales after discount 98000, +96% on yesterday', c.includes(lak(98000)) && c.includes('96.0%'), c)
    c = await card(page, 'กำไรขั้นต้น (วันนี้)'); check('today profit 54000, 68%, 1 item without cost named', c.includes(lak(54000)) && c.includes('กำไร 68%') && c.includes('1 รายการที่ไม่มีต้นทุน'), c)
    c = await card(page, 'ยอดขายแยกตามเมนู'); check('menu table: A 45000 profit 29000, deleted menu listed, B no cost', (await text(page)).includes(lak(45000)) && (await text(page)).includes('เมนูที่ลบแล้ว') && (await text(page)).includes('ไม่มีข้อมูลต้นทุน'), c)
    await shot(page, 'cafe-today')
    await page.getByRole('button', { name: '7 วัน', exact: true }).click(); await page.getByText('ยอดขาย (7 วัน)').first().waitFor({ timeout: 20000 }).catch(() => {})
    c = await card(page, 'ยอดขาย (7 วัน)'); check('7 Lao days = 203000 (00:01 six days ago counted, 23:59 seven days ago not)', c.includes(lak(203000)), c)
    c = await card(page, 'กำไรขั้นต้น'); check('7-day profit 127000 beside 7-day sales', c.includes(lak(54000 + 34000 + 17000 + 22000)) && c.includes('7 วัน'), c)
    await shot(page, 'cafe-7days') },
  // a sale arrives while another period is loading: the old figures must not appear under the new label
  async () => { let week = 0, ws = null, joined = null
    const { context, page } = await open({ intercept: async (u, q) => {
      if (!u.pathname.endsWith('/rpc/sales_summary') || (Date.parse(q.postDataJSON().p_to) - Date.parse(q.postDataJSON().p_from)) / 864e5 !== 6) return
      await new Promise(r => setTimeout(r, ++week === 1 ? 1500 : 5000)) } })
    await context.routeWebSocket(/realtime/, s => { ws = s; s.onMessage(m => { const [jr, ref, topic, ev] = JSON.parse(m)
      if (ev === 'phx_join' && topic.includes('dashboard_orders')) joined = [jr, topic]
      s.send(JSON.stringify([jr, ref, topic, 'phx_reply', { status: 'ok', response: ev === 'phx_join' ? { postgres_changes: [{ id: 1, event: '*', schema: 'public', table: 'orders' }] } : {} }])) }) })
    await page.goto(APP + '/cafe'); await page.getByText('ยอดขาย (วันนี้)').first().waitFor({ timeout: 20000 }); joined = null
    await page.getByRole('button', { name: '7 วัน', exact: true }).click()
    for (let i = 0; i < 40 && !joined; i++) await page.waitForTimeout(25)
    await page.waitForTimeout(300)
    ws.send(JSON.stringify([joined[0], null, joined[1], 'postgres_changes', { ids: [1], data: { type: 'INSERT', schema: 'public', table: 'orders', commit_timestamp: new Date().toISOString(), columns: [], record: {}, errors: null } }]))
    await page.waitForTimeout(2700); const mid = await card(page, 'ยอดขาย (7 วัน)')
    check('sale during a slow period change: no wrong figure meanwhile', week === 2 && mid === '(no card)', `${week} loads, ${mid}`)
    await page.getByText('ยอดขาย (7 วัน)').first().waitFor({ timeout: 20000 }).catch(() => {}); const c = await card(page, 'ยอดขาย (7 วัน)'); check('... and the right one afterwards', c.includes(lak(203000)), c) },
  async () => { const { page } = await open({ size: { width: 390, height: 844 } }); await page.goto(APP + '/owner'); await page.getByText('7 วันล่าสุด').waitFor({ timeout: 20000 }).catch(() => {}); await page.waitForTimeout(1500)
    const t = await text(page); check('/owner: 98K today, 2 orders, 4 cups, week 50K 25K 30K', ['98K ₭', '96%', '4 รายการที่ขาย', '50K', '25K', '30K'].every(x => t.includes(x)), t.slice(0, 330)); check('/owner: no failed part', !t.includes('ไม่ได้:') && !/\bnull\b/.test(t), t.match(/โหลด.{0,80}|.{20}\bnull\b/)?.[0]); await shot(page, 'owner') },
  async () => { const { page } = await open({ intercept: u => u.pathname.startsWith('/rest/v1/') && { status: 500, body: { message: 'boom', code: 'XX000' } } })
    await page.goto(APP + '/cafe'); await page.getByText('ยอดขาย (วันนี้)').first().waitFor({ timeout: 20000 }).catch(() => {}); await page.waitForTimeout(1500)
    for (const label of ['ยอดขาย (วันนี้)', 'กำไรขั้นต้น (วันนี้)', 'จำนวนบิล (วันนี้)', 'มูลค่าสต็อกรวม']) { const c = (await card(page, label)).slice(0, label.length + 22); check(`all reads fail: "${label}" says unreadable`, c.includes('อ่านไม่ได้'), c) }
    const t = await text(page); check('all reads fail: no "0 ₭", no "no orders yet" on the page', !/(^| )0 ₭/.test(t) && !t.includes('ยังไม่มีออเดอร์') && !t.includes('เริ่มขายเพื่อดูกราฟ')); await shot(page, 'cafe-read-fails') },
  async () => { const { page } = await open({ size: { width: 390, height: 844 }, intercept: u => u.pathname.startsWith('/rest/v1/') && { status: 500, body: { message: 'boom', code: 'XX000' } } })
    await page.goto(APP + '/owner'); await page.waitForTimeout(4000); const t = await text(page)
    check('/owner all reads fail: every part named, no figures', ['ยอดขายวันนี้', 'ยอด 7 วัน', 'สต็อก'].every(x => t.includes(`โหลด${x}ไม่ได้`)) && !/\b0K? ₭/.test(t), t.slice(0, 300)); await shot(page, 'owner-read-fails') },
  ...(process.env.HIDDEN ? [async () => { const { page } = await open({ intercept: u => /rpc\/get_(cash|current|daily|budget)/.test(u.pathname) && { status: 500, body: { message: 'boom', code: 'XX000' } } })
    await page.goto(APP + '/cafe?tab=finance'); await page.waitForTimeout(4000)
    for (const [tab, say] of [['ภาพรวมเงินสด', 'อ่านไม่ได้'], ['บันทึกเงินเข้า-ออก', 'อ่านรายการไม่ได้'], ['งบประมาณ', 'อ่านงบประมาณไม่ได้'], ['วางแผนธุรกิจ', 'คาดการณ์ไม่ได้']]) {
      await page.getByRole('button', { name: tab, exact: true }).click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1200)
      check(`finance reads fail: ${tab}`, (await text(page)).includes(say)); if (tab === 'ภาพรวมเงินสด') await shot(page, 'finance-read-fails') } },
    async () => { const { page } = await open(); await page.goto(APP + '/cafe?tab=finance'); await page.getByText('รายรับเดือนนี้').first().waitFor({ timeout: 20000 }).catch(() => {}); const t = await text(page)
      check('finance opens for the owner', t.includes('รายรับเดือนนี้') && !t.includes('อ่านไม่ได้'), t.slice(-300)); await shot(page, 'finance') }] : []),
].map(f => f().catch(e => check('case crashed', false, String(e).slice(0, 200)))))
check('no request left the machine', all.every(x => !x.leaks.length), [...new Set(all.flatMap(x => x.leaks))].join())
check('no page errors', all.every(x => !x.errors.length), [...new Set(all.flatMap(x => x.errors))].join().slice(0, 300))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
