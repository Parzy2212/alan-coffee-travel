// Forgotten password: the code from the email signs in, the link in the same email still sets a new password, errors are shown.
// Needs a running production build with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999.   node scripts/test-email-code.mjs [http://localhost:8788] [shotsDir]
import { launch } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:8788', SHOTS = process.argv[3]
const EMAIL = 'x@local.test', GOOD = '12345678'
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
const user = { id: '00000000-0000-4000-8000-0000000000b1', aud: 'authenticated', role: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const part = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const jwt = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated', email: EMAIL })}.c2ln`
const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'stub', user }
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

const browser = await launch()
async function open(size) {
  const ctx = await browser.newContext({ viewport: size, serviceWorkers: 'block' }), page = await ctx.newPage()
  const seen = { recover: [], verify: [], put: [], send: 200, verifyDown: false }
  await ctx.route('http://stub.localhost:54999/**', async route => {
    const q = route.request(), path = new URL(q.url()).pathname
    const answer = (status, body) => route.fulfill({ status, headers, json: body })
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    if (path === '/auth/v1/recover') { seen.recover.push(q.url()); return seen.send === 200 ? answer(200, {}) : answer(seen.send, { error_code: 'over_email_send_rate_limit', msg: 'limit' }) }
    if (path === '/auth/v1/verify') {
      if (seen.verifyDown) return route.abort()
      const body = q.postDataJSON(); seen.verify.push(body)
      return body.token === GOOD && body.type === 'recovery' && body.email === EMAIL ? answer(200, session) : answer(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' })
    }
    if (path === '/auth/v1/user') { if (q.method() === 'PUT') seen.put.push(q.postDataJSON()); return answer(200, user) }
    return answer(200, [])
  })
  return { ctx, page, seen }
}
const ask = async page => {
  await page.goto(APP + '/forgot-password')
  await page.getByLabel('อีเมล').fill(EMAIL)
  await page.getByRole('button', { name: 'ส่งอีเมล' }).click()
}
const alertText = page => page.locator('p[role=alert]').innerText({ timeout: 8000 })

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1366, height: 768 }]]) {
  const { ctx, page, seen } = await open(size)
  await ask(page)
  const box = page.getByLabel('รหัสจากอีเมล'), go = page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true })
  await box.waitFor()
  check(`${name}: the email is asked for once, its link leads to the page for a new password`, seen.recover.length === 1 && decodeURIComponent(seen.recover[0]).includes('/account/reset-password'), seen.recover.join())
  await box.fill('12345'); check(`${name}: too short a code cannot be sent`, await go.isDisabled())
  await box.fill('00000000'); await go.click()
  check(`${name}: a wrong code is told`, (await alertText(page)).includes('รหัสไม่ถูกต้อง'))
  check(`${name}: a wrong code stays on the page`, page.url().endsWith('/forgot-password'))
  check(`${name}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/email-code-${name}.png` })
  seen.verifyDown = true; await go.click(); await page.getByText('เช็กรหัสไม่สำเร็จ').waitFor({ timeout: 8000 })
  check(`${name}: no internet is not called a wrong code`, true); seen.verifyDown = false
  await box.fill('1234 5678'); check(`${name}: a pasted space is dropped`, await box.inputValue() === GOOD)
  await go.click()
  await page.waitForURL(u => !/forgot-password|\/login/.test(u.pathname), { timeout: 20000 }).catch(() => {})
  check(`${name}: the right code signs in and leaves the sign-in pages`, !/forgot-password|\/login/.test(page.url()), page.url())
  check(`${name}: signed in on this device`, await page.evaluate(() => !!JSON.parse(localStorage.getItem('alan_pos_session') ?? 'null')?.user))
  check(`${name}: the password is not changed`, seen.put.length === 0)
  await ctx.close()
}
{
  const { ctx, page, seen } = await open({ width: 390, height: 844 })
  seen.send = 429; await ask(page)
  check('too many emails: told, and no code box', (await alertText(page)).includes('บ่อยเกินไป') && await page.getByLabel('รหัสจากอีเมล').count() === 0)
  await ctx.close()
}
{
  const { ctx, page, seen } = await open({ width: 390, height: 844 })
  await page.goto(`${APP}/account/reset-password#access_token=${jwt}&expires_in=3600&expires_at=${exp}&refresh_token=stub&token_type=bearer&type=recovery`)
  const boxes = page.locator('input[type=password]')
  await boxes.first().waitFor({ timeout: 10000 })
  await boxes.nth(0).fill('new-pass-123'); await boxes.nth(1).fill('new-pass-123')
  await page.locator('button[type=submit]').click()
  await page.waitForURL(u => !u.pathname.includes('reset-password'), { timeout: 15000 }).catch(() => {})
  check('the link still sets a new password', seen.put.length === 1 && seen.put[0].password === 'new-pass-123', JSON.stringify(seen.put.length))
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
