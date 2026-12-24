// New shops cannot sign up; a staff invitation still can. Needs a production build with the stub address, no database:
// nothing leaves the browser except pages of the app itself, and the invitation lookup is answered here.
//   node scripts/test-shops-closed.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'chrome' })
const invite = { found: true, email: 'new@local.test', role: 'cashier', status: 'pending', expires_at: '2099-01-01T00:00:00Z', shop_name: 'Test Shop', inviter_name: 'Owner' }

async function visit(path, width, run) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' }), sent = [], errors = []
  await context.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url())
    if (u.origin === APP) return route.continue()
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    if (u.pathname.endsWith('/rpc/get_invitation_details')) return route.fulfill({ json: invite, headers: { 'access-control-allow-origin': '*' } })
    if (/\/(rest|auth)\/v1\//.test(u.pathname)) sent.push({ path: u.pathname, body: r.postData() })
    return route.abort()
  })
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message))
  await page.goto(APP + path)
  try { await run(page, sent) } catch (e) { check(`${path} ${width}`, false, String(e).slice(0, 300)) }
  check(`${path} ${width} fits, no page errors`, !errors.length && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), errors.join())
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${path.replace(/\W+/g, '_')}-${width}.png`, fullPage: true })
  await context.close()
}
const closed = async (page, name) => {
  await page.getByRole('heading', { name: 'ยังไม่เปิดรับร้านใหม่' }).waitFor({ timeout: 15000 })
  check(`${name} closed, no form`, await page.locator('input').count() === 0 && await page.getByRole('link', { name: 'เข้าสู่ระบบ' }).getAttribute('href') === '/login')
}
for (const w of [390, 1280]) await Promise.all([
  ...['/signup', '/signup?invite=', '/onboarding', '/pos-product/pricing'].map(p => visit(p, w, page => closed(page, `${p} ${w}`))),
  visit('/pos-product', w, async page => {
    await page.getByText('ยังไม่เปิดรับร้านใหม่').first().waitFor()
    check(`/pos-product ${w} no way to sign up`, !/href="\/(signup|onboarding|pos-product\/pricing|cafe)/.test(await page.content()) && !/ฟรี|Beta|สมัคร/.test(await page.locator('main').innerText()))
  }),
  visit('/login', w, async page => { await page.locator('input[type=email]').waitFor(); check(`/login ${w} no sign-up link`, await page.locator('a[href^="/signup"]').count() === 0) }),
  visit('/login?invite=abc', w, async page => { await page.locator('a[href="/signup?invite=abc"]').waitFor({ timeout: 15000 }); check(`/login ${w} invited: sign-up link`, true) }),
  visit('/accept-invite?token=abc', w, async page => { await page.locator('a[href="/signup?invite=abc"]').waitFor({ timeout: 15000 }); check(`/accept-invite ${w} sign-up link`, true) }),
  visit('/signup?invite=abc', w, async (page, sent) => {
    await page.getByText('Test Shop').first().waitFor({ timeout: 15000 })
    check(`/signup ${w} invited: e-mail filled in, no terms claimed`, await page.locator('input[type=email]').inputValue() === invite.email && !(await page.locator('main').innerText()).includes('เงื่อนไข'))
    for (const i of [0, 1]) await page.locator('input[type=password]').nth(i).fill('test-password')
    await page.getByRole('button', { name: 'สร้างบัญชี' }).click()
    for (let i = 0; i < 40 && !sent.some(s => s.path.endsWith('/signup')); i++) await page.waitForTimeout(100)
    check(`/signup ${w} invited: the form is sent`, sent.some(s => s.path.endsWith('/auth/v1/signup') && s.body?.includes(invite.email)), JSON.stringify(sent))
  }),
])
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
