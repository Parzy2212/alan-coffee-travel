// Item 9 (where an account lands after signing in) and item 7 (auto print switch: receipt + close-shift summary).
// Runs on a LOCAL copy only, see scripts/local-copy-browser.mjs for the setup. It sells and closes shifts on that copy.
//   node scripts/test-login-print.mjs [http://localhost:3150] [shotsDir]
// Copy needs: ceo-owner/manager/cashier@local.test, PIN 1357 (cashier) and 2468 (manager), no open cash session,
// and for the invite case INVITE_TOKEN = a pending cashier invitation for sprint-invitee@local.test (id ...00f).
import { mkdirSync } from 'node:fs'
import { launch, openContext, rpcAs, STUB } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150'
const SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const SHOP = '9afdd9eb-728d-4e36-8077-492c92dbef30'
const U = n => ({ id: `ce000000-0000-0000-0000-00000000000${n[0]}`, email: n[1] })
const OWNER = U(['a', 'ceo-owner@local.test']), MANAGER = U(['b', 'ceo-manager@local.test']), CASHIER = U(['c', 'ceo-cashier@local.test']), INVITEE = U(['f', 'sprint-invitee@local.test'])
const users = Object.fromEntries([OWNER, MANAGER, CASHIER, INVITEE].map(u => [u.email, u]))
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await launch()
const all = []
const open = async o => { const x = await openContext(browser, { users, ...o }); all.push(x); return x }
const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` })
const roleLookup = u => u.pathname === '/rest/v1/shop_users' && u.searchParams.get('select') === 'role'

// no real request may leave: one probe must be answered by the copy before anything else runs
{ const { context, page, calls } = await open(); await page.goto(APP + '/login')
  const s = await page.evaluate(u => fetch(u).then(r => r.status), `http://${STUB}/rest/v1/categories?select=id&limit=1`)
  if (s !== 200 || !calls.length) throw new Error('probe was not answered by the local copy: ' + s)
  await context.close() }

async function login(name, user, want, { query = '', intercept, slow = 0 } = {}) {
  const { context, page } = await open({ intercept })
  await page.goto(`${APP}/login${query}`)
  await page.locator('input[type=email]').fill(user.email); await page.locator('input[type=password]').fill('any-password')
  const t = Date.now(); await page.locator('button[type=submit]').click()
  await page.waitForURL(u => u.pathname !== '/login', { timeout: 20000 }).catch(() => {})
  const at = new URL(page.url()).pathname, took = Date.now() - t
  check(`9 ${name} -> ${want}`, at === want && took >= slow, `${at} ${took}ms`)
  if (name === 'cashier') { await page.waitForTimeout(1500); await shot(page, 'item9-cashier-lands-pos') }
  await context.close()
}
const loginCases = [
  () => login('cashier', CASHIER, '/pos'),
  () => login('manager', MANAGER, '/cafe'),
  () => login('owner', OWNER, '/cafe'),
  () => login('cashier with ?next', CASHIER, '/queue', { query: '?next=/queue' }),
  () => login('cashier, role lookup fails', CASHIER, '/cafe', { intercept: u => roleLookup(u) && { status: 500, body: { message: 'x' } } }),
  () => login('cashier, role lookup never answers', CASHIER, '/cafe', { intercept: u => roleLookup(u) && 'hang', slow: 7500 }),
  async () => { const { context, page } = await open({ signedIn: CASHIER }); await page.goto(APP + '/login')
    await page.waitForURL('**/pos', { timeout: 20000 }).catch(() => {}); check('9 already signed-in cashier opening /login -> /pos', page.url().endsWith('/pos'), page.url()); await context.close() },
  async () => { const { context, page } = await open(); await page.goto(APP + '/login')
    await page.locator('input[type=email]').fill('nobody@local.test'); await page.locator('input[type=password]').fill('x'); await page.locator('button[type=submit]').click()
    const ok = await page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง').waitFor({ timeout: 10000 }).then(() => true, () => false)
    check('9 wrong password: message, button usable again', ok && await page.locator('button[type=submit]').isEnabled()); await context.close() },
  async () => { const token = process.env.INVITE_TOKEN; if (!token) { check('9 accept invite', false, 'INVITE_TOKEN not set'); return }
    const { context, page } = await open({ signedIn: INVITEE }); await page.goto(`${APP}/accept-invite?token=${token}`)
    await page.getByRole('button', { name: 'ตอบรับคำเชิญ', exact: true }).click()
    await page.waitForURL('**/pos', { timeout: 20000 }).catch(() => {}); check('9 accept a cashier invite -> /pos', page.url().endsWith('/pos'), page.url()); 
    // the same link opened again, then its button
    const again = await open({ signedIn: INVITEE }); await again.page.goto(`${APP}/accept-invite?token=${token}`)
    await again.page.getByRole('link', { name: 'ไปยังหน้าของฉัน' }).click()
    await again.page.waitForURL('**/pos', { timeout: 20000 }).catch(() => {}); check('9 used invite link, its button -> /pos', again.page.url().endsWith('/pos'), again.page.url())
    await context.close(); await again.context.close() },
  async () => { const { context, page } = await open(); await page.goto(`${APP}/login?invite=a%2Bb`)
    await page.locator('input[type=email]').fill(INVITEE.email); await page.locator('input[type=password]').fill('any-password'); await page.locator('button[type=submit]').click()
    await page.waitForURL('**/accept-invite?token=a%2Bb', { timeout: 20000 }).catch(() => {}); check('9 signing in from an invitation -> back to it', page.url().endsWith('/accept-invite?token=a%2Bb'), page.url()); await context.close() },
  async () => { const { context, page } = await open({ signedIn: INVITEE }); await page.goto(`${APP}/signup?invite=a%2Bb`)
    await page.waitForURL('**/accept-invite?token=a%2Bb', { timeout: 20000 }).catch(() => {}); check('9 signed-in invitee opening /signup?invite -> the invitation', page.url().endsWith('/accept-invite?token=a%2Bb'), page.url()); await context.close() },
  async () => { const { context, page } = await open({ signedIn: CASHIER }); await page.addInitScript(() => new MutationObserver(() => { if (document.body?.innerText.includes('ยังไม่เปิดรับร้านใหม่')) window.name = 'closed' }).observe(document, { childList: true, subtree: true }))
    await page.goto(APP + '/signup')
    await page.waitForURL('**/pos', { timeout: 20000 }).catch(() => {}); check('9 signed-in cashier opening /signup -> /pos', page.url().endsWith('/pos') && await page.evaluate(() => window.name) !== 'closed', page.url()); await context.close() },
]

const prints = p => p.evaluate(() => window.__prints)
const digits = async (p, s) => { for (const d of s) await p.getByRole('button', { name: d, exact: true }).last().click() }
// the same steps in both looks of the POS: only the words and the way to a PIN box differ
const LOOKS = {
  classic: { add: /เพิ่มลงตะกร้า/, again: 'ทำออเดอร์ใหม่',
    pay: /^ยืนยันชำระ/, pin: (p, which) => p.getByRole('button', { name: 'PIN' })[which](), print: on => on ? 'พิมพ์ใบสรุปอีกครั้ง' : '🖨 พิมพ์ใบสรุป' },
  new: { add: /เพิ่มลงบิล/, again: 'บิลใหม่',
    pay: /^รับเงินแล้ว/, pin: (p, which) => p.getByRole('button', { name: /PIN/ })[which](), print: on => on ? 'พิมพ์ใบสรุปอีกครั้ง' : 'พิมพ์ใบสรุป' },
}
async function posRun(look, label, storage, on) {
  const L = LOOKS[look]; label = `${look} ${label}`; storage = { alan_lang: 'th', pos_look: look, ...storage }
  const { context, page } = await open({ signedIn: CASHIER, storage }); page.setDefaultTimeout(12000)
  await page.goto(APP + '/pos'); await page.getByText('ลืม PIN').first().waitFor({ timeout: 20000 })
  // on-screen keys: typing the PIN on a keyboard also triggers the menu's number shortcuts behind the pad
  await digits(page, '1357')
  await page.getByRole('button', { name: look === 'new' ? 'เพิ่มเติม' : 'เปิด/ปิดกะ' }).waitFor()
  await page.getByRole('button', { name: /Americano/ }).click()
  await page.getByRole('button', { name: /เย็น$/ }).click()
  await page.getByRole('button', { name: L.add }).click()
  await page.getByRole('button', { name: /ชำระเงิน|รับเงิน/ }).first().click()
  await page.getByRole('button', { name: 'พอดี', exact: true }).click()
  await page.getByRole('button', { name: L.pay }).click()
  await page.getByText(on ? 'ส่งพิมพ์แล้ว' : 'พิมพ์อัตโนมัติปิดอยู่').waitFor({ timeout: 15000 })
  check(`7 ${label}: prints after paying = ${on ? 1 : 0}`, await prints(page) === (on ? 1 : 0), String(await prints(page)))
  await shot(page, `item7-pay-${label}`)
  if (look === 'new' && !on) { await page.getByRole('button', { name: 'พิมพ์ใบเสร็จ' }).click(); await page.getByText('ส่งพิมพ์แล้ว').waitFor(); check(`7 ${label}: prints when asked right after the sale`, await prints(page) === 1) }
  const again = page.getByRole('button', { name: L.again })
  if (await again.count()) await again.click()
  await again.waitFor({ state: 'detached' })
  if (look === 'new') await page.getByRole('button', { name: 'เพิ่มเติม' }).click()
  await page.getByRole('button', { name: 'เปิด/ปิดกะ' }).click()
  await page.getByRole('button', { name: 'นับเงินปิดกะ' }).click()
  const st = await rpcAs(CASHIER, 'cash_session_state', { p_shop_id: SHOP })
  await digits(page, ['1', '00', '00', '0']); await page.getByRole('button', { name: 'ต่อไป: ใส่ PIN', exact: true }).click(); await digits(page, '1357')
  await page.getByRole('button', { name: 'ยืนยันยอดที่นับ' }).click()
  const want = on ? 'ยืนยันปิดกะ และพิมพ์ใบสรุป' : 'ยืนยันปิดกะ'
  await page.getByText('ผลการนับ และยืนยัน 2 คน').waitFor()
  check(`7 ${label}: confirm button "${want}"`, await page.getByRole('button', { name: want, exact: true }).count() === 1, `session ${st.body?.session?.status}`)
  await shot(page, `item7-confirm-${label}`)
  const reason = page.getByPlaceholder(/ลูกค้าไม่รับเงินทอน/); if (await reason.count()) await reason.fill('ทดสอบ')
  await L.pin(page, 'last').click(); await digits(page, '2468')
  const before = await prints(page)
  await page.getByRole('button', { name: want, exact: true }).click()
  await page.getByText(on ? 'ส่งไปพิมพ์แล้ว' : 'ไม่ได้พิมพ์อัตโนมัติ').waitFor({ timeout: 15000 })
  check(`7 ${label}: prints on close = ${on ? 1 : 0}`, await prints(page) - before === (on ? 1 : 0))
  await shot(page, `item7-summary-${label}`)
  await page.getByRole('button', { name: L.print(on), exact: true }).click()
  await page.getByText('ส่งไปพิมพ์แล้ว').waitFor()
  check(`7 ${label}: the print button prints once more`, await prints(page) - before === (on ? 2 : 1))
  await context.close()
}
async function drawer() {
  for (const look of ['classic', 'new']) for (const [label, storage, on] of [['off', { pos_auto_print: 'false' }, false], ['default-on', {}, true]]) {
    const s = await rpcAs(CASHIER, 'cash_session_state', { p_shop_id: SHOP })
    if (!s.body.session) { const o = await rpcAs(CASHIER, 'cash_session_open', { p_shop_id: SHOP, p_pin: '1357', p_opening_cash: s.body.carried_over ?? 0, p_reason: null }); if (o.status !== 200 || o.body.ok === false) throw new Error('open session: ' + JSON.stringify(o)) }
    await posRun(look, label, storage, on).catch(async e => { check(`7 ${look} ${label} finished`, false, String(e).slice(0, 400)); await shot(all.at(-1).page, `fail-${look}-${label}`).catch(() => {}) })
  }
}
const only = process.env.ONLY // '7' or '9' runs one half
const pool = only === '7' ? [] : [...loginCases]
const worker = async () => { for (let f; (f = pool.shift());) await f().catch(e => check('9 case finished', false, String(e).slice(0, 300))) }
await Promise.all([worker(), worker(), only === '9' ? null : drawer()])
check('no request left the machine', all.every(x => !x.leaks.length), JSON.stringify(all.flatMap(x => x.leaks)))
check('no page errors', all.every(x => !x.errors.length), JSON.stringify(all.flatMap(x => x.errors)))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
