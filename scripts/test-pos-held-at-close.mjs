// Closing a shift while a table has not paid: how many bills are held, their total and a way to the list, before the count
// and on the confirm step. A reminder only: the shift still closes. Stub only, see pos-look-stub.mjs.
//   node scripts/test-pos-held-at-close.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const SESSION = { id: 'c0000000-0000-4000-8000-000000000001', status: 'open', opened_at: new Date().toISOString(), opened_by: 'A', opening_cash: 0, carried_over: 0 }
const held = (n, total_lak, note = null) => ({ id: `80000000-0000-4000-8000-00000000000${n}`, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 144e5).toISOString(), table_number: `T${n}`, customer_name: null, cart_items: [], bill: null, total_lak, note })
const WORDS = {
  th: { warn: 'ยังมีบิลที่พักไว้ 2 บิล รวม 53,000', any: 'ยังมีบิลที่พักไว้', show: 'ดูบิลที่พัก' },
  lo: { warn: 'ຍັງມີບິນທີ່ພັກໄວ້ 2 ບິນ ລວມ 53,000', any: 'ຍັງມີບິນທີ່ພັກໄວ້', show: 'ເບິ່ງບິນທີ່ພັກ' },
  en: { warn: '2 held bills are not paid yet, 53,000', any: 'held bills are not paid', show: 'See held bills' },
}
const browser = await launch()
async function run(name, look, lang, bills, steps, opts = {}) {
  const x = await openPos(browser, APP, { look, lang, session: SESSION, ...opts }), p = x.page, w = WORDS[lang]
  x.state.held = bills
  const u = {
    w, warn: p.getByRole('status').filter({ hasText: w.any }), exact: p.getByText(w.warn, { exact: false }),
    // on a phone the new look keeps it behind the ... menu; the classic look has this button in Thai only
    open: async () => { const b = p.locator('button').filter({ hasText: /เปิด\/ปิดกะ|ເປີດ\/ປິດກະ|Open\/close shift/ }); await b.first().waitFor({ state: 'attached' }); if (look === 'new' && opts.touch) await p.locator('button[aria-haspopup]').last().click(); await b.filter({ visible: true }).first().click() },
    toCount: async () => { if (look === 'classic') await p.getByRole('button', { name: 'นับเงินปิดกะ' }).click(); else await p.getByRole('dialog').locator('button[class*=btnMain]').last().click() },
    type: async k => { for (const c of k) await p.getByRole('button', { name: c, exact: true }).last().click() },
  }
  try { await steps(p, u, x); check(`${look} ${lang}: ${name}, no page errors`, !x.errors.length, x.errors.join().slice(0, 300)) }
  catch (e) { check(`${look} ${lang}: ${name}`, false, String(e).slice(0, 600)) }
  await x.context.close()
}
const TWO = () => [held(1, 28000), held(2, 25000), held(3, 99000, 'practice')]
await Promise.all(['new', 'classic'].map(async look => {
  const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}-${look}.png` })
  await run('two tables have not paid', look, 'th', TWO(), async (p, u, x) => {
    await u.open(); await u.toCount(); await u.exact.waitFor(); check(`${look}: said before the count, the practice bill is left out`, true); await shot(p, 'count')
    await u.type('5000'); await p.getByRole('button', { name: /PIN/ }).last().click(); await u.type('1234')
    let go; x.state.hold.cash_session_count = new Promise(ok => { go = ok }); await p.getByRole('button', { name: /^ยืนยันยอดที่นับ/ }).click(); await p.waitForTimeout(300)
    check(`${look}: while the count is being saved the list cannot be opened over it`, await p.getByRole('button', { name: u.w.show, exact: true }).isDisabled())
    x.state.held = [held(1, 28000)]; go(); await p.waitForFunction(() => !/ซ่อนไว้/.test(document.body.innerText)); await p.getByText('ยังมีบิลที่พักไว้ 1 บิล รวม 28,000').waitFor()
    check(`${look}: said again on the confirm step, without the bill another tablet sold meanwhile`, x.state.session.status === 'counted'); await shot(p, 'confirm')
    await p.getByRole('button', { name: /ปิดกะโดยไม่มีคนตรวจ/ }).first().click(); await p.waitForTimeout(800)
    check(`${look}: the shift closes all the same`, x.state.rpc.some(r => r.fn === 'cash_session_close') && x.state.session === null && x.state.held.length === 1)
    const args = x.state.rpc.filter(r => /cash_session_(count|close)/.test(r.fn)).map(r => Object.keys(r.args).sort().join()); check(`${look}: nothing new is sent to the database`, args.join('|') === 'p_counted,p_pin,p_shop_id|p_diff_reason,p_manager_pin,p_pin,p_shop_id', args.join('|'))
  })
  await run('the button', look, 'th', TWO(), async (p, u) => {
    await u.open(); await u.toCount(); await p.getByRole('button', { name: u.w.show, exact: true }).click()
    await p.locator('button', { hasText: 'เรียกคืน' }).first().waitFor(); check(`${look}: opens the held list, the shift window is gone`, await p.getByRole('button', { name: /^ยืนยันยอดที่นับ/ }).count() === 0)
  })
  await run('a bill held on another tablet since', look, 'th', [], async (p, u, x) => {
    await p.waitForTimeout(1500); x.state.held = TWO(); await u.open(); await u.toCount(); await u.exact.waitFor(); check(`${look}: is in it`, true)
  })
  for (const [name, bills] of [['nothing held', []], ['only practice bills', [held(3, 99000, 'practice')]]]) await run(name, look, 'th', bills, async (p, u) => {
    await u.open(); await u.toCount(); await p.waitForTimeout(700); check(`${look}: ${name}: no warning`, await u.warn.count() === 0)
  })
  await run('the held list cannot be read', look, 'th', TWO(), async (p, u, x) => {
    await x.context.route(v => v.pathname.endsWith('/held_orders'), r => r.abort()); await u.open(); await u.toCount(); await p.getByText('อ่านรายการบิลที่พักไม่ได้').waitFor(); check(`${look}: says so instead of nothing`, await u.warn.count() === 0)
  })
  for (const lang of ['lo', 'en']) await run('words', look, lang, TWO(), async (p, u) => { await u.open(); await u.toCount(); await u.exact.waitFor(); check(`${look} ${lang}: in this language`, await p.getByRole('button', { name: u.w.show, exact: true }).count() === 1); await shot(p, lang) })
  await run('phone', look, 'th', TWO(), async (p, u) => { await u.open(); await u.toCount(); await u.exact.waitFor(); const b = await p.getByRole('button', { name: u.w.show, exact: true }).boundingBox(); check(`${look}: the button is on the screen and big enough to tap`, b.height >= 44 && b.x >= 0 && b.x + b.width <= 390, JSON.stringify(b)); await shot(p, 'phone') }, { size: { width: 390, height: 844 }, touch: true })
}))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
