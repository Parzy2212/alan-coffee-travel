// Cash drawer: the digits of a PIN never become part of the amount, and what is typed stays in sight beside the keys.
// The cashier here does what people do: type the amount, then the PIN, and tap only what the screen asks for.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-drawer-keys.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { openPos } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const SESSION = { id: 's1', status: 'open', opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', opening_cash: 1000000, carried_over: 1000000, opening_reason: null, counted_at: null, counted_by: null }
const RESULT = { counted: 140000, expected: 150000, difference: -10000, cash_before_open: 0, cash_sales: 50000, paid_out: 0, paid_in: 0, recounts: 0 }
const COUNTED = { ...SESSION, status: 'counted', counted_at: '2026-01-02T09:00:00Z', counted_by: 'Noi' }
const FLOWS = [
  { name: 'pay out', session: SESSION, go: /^จ่าย(เงิน)?ออก$/, choose: 'ซื้อน้ำแข็ง', type: '700000', pin: '1234', fn: 'cash_movement_add', amount: a => a.p_amount, sent: a => a.p_pin },
  { name: 'deposit', session: SESSION, go: /^จ่าย(เงิน)?ออก$/, choose: 'ฝากธนาคาร / เจ้าของเก็บ', type: '700000', pin: '1234', fn: 'cash_deposit_add', amount: a => a.p_amount, sent: a => a.p_pin },
  { name: 'pay in', session: SESSION, go: /^ใส่เงินเข้า$/, choose: 'เติมเงินทอน', type: '700000', pin: '1234', fn: 'cash_movement_add', amount: a => a.p_amount, sent: a => a.p_pin },
  { name: 'count', session: SESSION, go: /^นับเงิน/, type: '700000', pin: '1234', fn: 'cash_session_count', amount: a => a.p_counted, sent: a => a.p_pin },
  { name: 'recount', session: COUNTED, go: /^ผู้จัดการนับซ้ำ/, type: '700000', pin: '1234', fn: 'cash_session_recount', amount: a => a.p_counted, sent: a => a.p_manager_pin },
  { name: 'opening, amount as offered', session: null, type: '', want: 500000, pin: '1234', fn: 'cash_session_open', amount: a => a.p_opening_cash, sent: a => a.p_pin },
  { name: 'opening, another amount', session: null, type: '700000', reason: true, pin: '1234', fn: 'cash_session_open', amount: a => a.p_opening_cash, sent: a => a.p_pin },
]

async function run(browser, look, flow, size) {
  const tag = `${look} ${size.width}: ${flow.name}`, x = await openPos(browser, APP, { look, size }), p = x.page, calls = []
  try {
    await x.context.route(u => u.pathname.startsWith('/rest/v1/rpc/cash_'), route => {
      if (route.request().method() === 'OPTIONS') return route.fallback()
      const fn = new URL(route.request().url()).pathname.split('/').pop()
      if (fn !== 'cash_session_state') calls.push({ fn, args: route.request().postDataJSON() })
      const body = fn === 'cash_session_state' ? { session: flow.session, carried_over: 500000, cash_since_count: 0, carried_from: null, movements: [], sales: { bills: 1, by_method: { cash: { bills: 1 } }, total: 50000 }, result: flow.session === COUNTED ? RESULT : null } : { ok: true }
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
    })
    if (size.width < 600 && look === 'new') await p.getByRole('button', { name: 'ฝึกขาย / แจ้งปัญหา' }).click()
    await p.getByRole('button', { name: 'เปิด/ปิดกะ' }).first().click()
    const box = p.getByRole('dialog'), pad = async keys => { for (const n of keys) await box.locator('button', { hasText: new RegExp(`^${n}$`) }).click() }
    const press = name => box.getByRole('button', { name }).last().click()
    const main = /^(ต่อไป|บันทึก|ยืนยันยอดที่นับ|เริ่มกะ)/, screenshot = n => SHOTS && p.screenshot({ path: `${SHOTS}/drawer-${flow.name.replace(/\W+/g, '-')}-${n}-${look}-${size.width}.png` })
    // the whole keypad and the box being typed in, without scrolling
    const inSight = value => box.evaluate((d, v) => {
      const keys = [...d.querySelectorAll('button')].filter(b => /^([0-9]|00|⌫|ลบ)$/.test(b.innerText.trim())), typed = [...d.querySelectorAll('button, [role=button]')].filter(b => b.innerText.trim().startsWith(v)).slice(0, 1)
      return keys.length === 12 && typed.length === 1 && [...keys, ...typed].every(b => { const r = b.getBoundingClientRect(); return r.height > 0 && [.1, .9].every(k => b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height * k))) })
    }, value)
    if (flow.go) await press(flow.go)
    await box.locator('button', { hasText: /^5$/ }).waitFor()
    if (flow.choose) await press(flow.choose)
    await pad(flow.type)
    if (flow.reason) await box.locator('input').first().fill('ฝากธนาคาร')
    const amount = flow.want ?? Number(flow.type), shown = amount.toLocaleString('en-US')
    check(`${tag}: the amount and all keys are in sight together`, await inSight(shown)); await screenshot(1)
    // a PIN box on the screen invites the PIN; without one the only way on is the main button
    if (!await box.getByText(/PIN (ของ|ผู้จัดการ$)/).count()) await press(main)
    await pad(flow.pin); await screenshot(2)
    check(`${tag}: the PIN and all keys are in sight together`, await inSight('••••'))
    check(`${tag}: the amount is still ${shown}, also on the button that saves it`, (await box.getByRole('button', { name: main }).last().innerText()).includes(shown), await box.getByRole('button', { name: main }).last().innerText())
    for (let i = 0; i < 2 && !calls.length; i++) { await press(main); await p.waitForTimeout(400); if (!calls.length) await pad(flow.pin) } // refused for a missing PIN: typed again, as people do
    check(`${tag}: saved with the amount and the PIN as typed`, calls.length === 1 && calls[0].fn === flow.fn && flow.amount(calls[0].args) === amount && flow.sent(calls[0].args) === flow.pin, JSON.stringify(calls))
    check(`${tag}: no page errors`, !x.errors.length, x.errors.join(' | '))
  } catch (e) { check(`${tag}: finished`, false, String(e).slice(0, 400)) } finally { await x.context.close() }
}
const browser = await chromium.launch({ channel: 'msedge' })
for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) for (const look of ['new', 'classic']) await Promise.all(FLOWS.map(f => run(browser, look, f, size)))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
