// Signing out on one device leaves the other devices of the same account signed in: the till keeps selling. Only
// "sign out of all devices" ends them all. No database: the sign-in server is played here, with one session per device
// and the scopes of the real one (/logout without a scope ends every session of the account).
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999:  node scripts/test-fault-30.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, SHOP } from './pos-look-stub.mjs'
const { openContext, sessionOf, jwt, STUB } = await import('./local-copy-browser.mjs')
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const USER = { id: 'aaaaaaaa-0000-4000-8000-00000000000a', email: 'cashier@local.test' }, PASSWORD = 'right-one'
const PHONE = { width: 360, height: 740 }, TABLET = { width: 768, height: 1024 }, DESKTOP = { width: 1366, height: 768 }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

function signInServer() {
  const live = new Map() // session id -> its refresh token
  const parent = new Map() // session id -> the token before it
  const s = { live, logouts: [], renewed: [], logoutFails: false }
  let n = 0
  const issue = (sid, refresh = `${sid}.${++n}`) => {
    live.set(sid, refresh)
    return { ...sessionOf(USER), access_token: jwt({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'authenticated', session_id: sid }), refresh_token: refresh }
  }
  s.device = sid => ({ alan_pos_session: JSON.stringify(issue(sid)) })
  s.answer = (u, q) => {
    const sid = JSON.parse(Buffer.from((q.headers().authorization ?? '').split('.')[1] ?? 'e30', 'base64url')).session_id
    if (u.pathname === '/auth/v1/logout') {
      const scope = u.searchParams.get('scope') ?? 'global'
      s.logouts.push(`${sid} ${scope}`)
      if (s.logoutFails) return [500, { error_code: 'unexpected_failure', msg: 'server error' }]
      if (!live.has(sid)) return [403, { error_code: 'session_not_found', msg: 'no session' }]
      for (const id of [...live.keys()]) if (scope === 'global' || (scope === 'local') === (id === sid)) live.delete(id)
      return [204]
    }
    if (u.pathname === '/auth/v1/token') {
      const b = q.postDataJSON() ?? {}
      if (u.searchParams.get('grant_type') === 'password') return b.email === USER.email && b.password === PASSWORD ? [200, issue(`again${++n}`)] : [400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }]
      const holder = tokens => [...tokens].find(([, refresh]) => refresh === b.refresh_token)?.[0]
      // the answer to the last renewal got lost: Supabase then gives the current token again (docs: refresh token reuse)
      const again = holder(parent)
      if (live.has(again)) { s.renewed.push(again); return [200, issue(again, live.get(again))] }
      const id = holder(live)
      if (!id) return [400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }]
      s.renewed.push(id)
      parent.set(id, b.refresh_token)
      return [200, issue(id)]
    }
    return live.has(sid) ? [200, sessionOf(USER).user] : [403, { error_code: 'session_not_found', msg: 'no session' }]
  }
  return s
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const connect = (context, server, link = {}) => context.route(u => u.host === STUB && (link.off || u.pathname.startsWith('/auth/')), r => {
  const q = r.request()
  if (link.off) return r.abort('internetdisconnected')
  if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
  const [status, body] = server.answer(new URL(q.url()), q)
  return r.fulfill({ status, headers: cors, ...(body ? { contentType: 'application/json', body: JSON.stringify(body) } : {}) })
})

const browser = await launch()
const stored = page => page.evaluate(() => localStorage.getItem('alan_pos_session'))
const at = (page, path) => page.waitForURL(u => u.pathname === path, { timeout: 15000 }).then(() => true, () => false)
// what an hour does to a device: the session it holds has run out and must be renewed
const hourPasses = page => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('alan_pos_session'))
  s.expires_at = Math.floor(Date.now() / 1000) - 60
  localStorage.setItem('alan_pos_session', JSON.stringify(s))
})
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }) }

async function start(name, steps) {
  const server = signInServer(), open = []
  const t = {
    server,
    till: async () => {
      const x = await openPos(browser, APP, { size: DESKTOP, storage: server.device('till') })
      open.push(x.context)
      await connect(x.context, server)
      await x.page.getByText('ครัวซองต์').first().click()
      await x.page.waitForFunction(() => (localStorage.getItem('pos_cart') ?? '').includes('Croissant'))
      return x.page
    },
    device: async (sid, size, path) => {
      const link = { off: false }
      const x = await openContext(browser, { size, storage: server.device(sid), intercept: u => {
        if (!u.pathname.startsWith('/rest/v1/')) return
        const what = u.pathname.slice('/rest/v1/'.length)
        if (what === 'rpc/get_invitation_details') return { status: 200, body: { found: true, email: 'new@local.test', role: 'cashier', status: 'pending', expires_at: new Date(Date.now() + 864e5).toISOString(), shop_name: 'Test Shop', inviter_name: 'Owner' } }
        // the sales figures are not needed: the back office then says so and keeps its menu
        if (what.startsWith('rpc/')) return { status: 500, body: { message: 'no figures in this test' } }
        return { status: 200, body: what === 'shop_users' ? [{ shop_id: SHOP, role: 'owner', active: true, user_id: USER.id }] : [] }
      } })
      open.push(x.context)
      await connect(x.context, server, link)
      x.page.setDefaultTimeout(10000)
      await x.page.goto(APP + path)
      return Object.assign(x.page, { offline: async off => { link.off = off; await x.context.setOffline(off) } })
    },
    // the till an hour later: its session is renewed, the selling page is open and the bill is still there
    tillSells: async page => {
      const before = server.renewed.length
      await hourPasses(page)
      await page.reload()
      const menu = await page.getByText('ครัวซองต์').first().waitFor({ timeout: 12000 }).then(() => true, () => false)
      check(`${name}: the till still sells an hour later`, menu && new URL(page.url()).pathname === '/pos' && server.renewed.slice(before).includes('till'), `at ${page.url()}, sign-outs: ${server.logouts}`)
      check(`${name}: the bill on the till is still there`, await page.evaluate(() => (localStorage.getItem('pos_cart') ?? '').includes('Croissant')))
    },
  }
  try { await steps(t) } catch (e) { check(`${name}: finished`, false, String(e).slice(0, 300)) } finally { for (const c of open) await c.close() }
}
const cases = []
const run = (name, steps) => cases.push([name, steps])

const me = page => page.getByRole('button', { name: USER.email })
async function openMenu(page) {
  const more = page.getByRole('button', { name: /ไปหน้าอื่น/ })
  await page.locator('.cafe-sidebar').getByText(USER.email).first().waitFor({ state: 'attached' })
  if (await more.isVisible()) await more.click()
  await me(page).click()
  return page.getByRole('button', { name: 'ออกจากระบบ' })
}
const isOut = async (what, page) => check(what, await at(page, '/login') && !await stored(page), page.url())

run('nobody signs out', async t => { await t.tillSells(await t.till()) })

run('the answer to a renewal is lost', async t => {
  const till = await t.till()
  await till.evaluate(async url => {
    const { refresh_token } = JSON.parse(localStorage.getItem('alan_pos_session'))
    await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token }) })
  }, `http://${STUB}/auth/v1/token?grant_type=refresh_token`)
  check('the answer to a renewal is lost: the server has renewed, the till does not know', t.server.renewed.includes('till') && !(await stored(till)).includes(t.server.live.get('till')))
  await t.tillSells(till)
})

run('signed out on a phone', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe'), out = await openMenu(phone)
  await phone.waitForTimeout(500) // the menu slides in
  const box = await out.boundingBox()
  check('signed out on a phone: the button is on the screen', box && box.x >= 0 && box.x + box.width <= PHONE.width && box.y >= 0 && box.y + box.height <= PHONE.height, JSON.stringify(box))
  await shot(phone, 'phone-menu')
  await out.click()
  await isOut('signed out on a phone: the phone shows the sign-in page', phone)
  check('signed out on a phone: its own session is ended on the server', !t.server.live.has('phone'))
  await shot(phone, 'phone-signed-out')
  await t.tillSells(till)
  await shot(till, 'till-after')
})

run('sign out pressed twice', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe')
  await (await openMenu(phone)).dblclick()
  await isOut('sign out pressed twice: the phone shows the sign-in page', phone)
  await t.tillSells(till)
})

run('signed out without internet', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe'), out = await openMenu(phone)
  await phone.offline(true)
  await out.click()
  // signing out opens another page, which without internet is the browser's own error page: that one refuses localStorage
  await phone.waitForFunction(() => location.protocol === 'chrome-error:' || !localStorage.getItem('alan_pos_session'))
  await phone.offline(false)
  await phone.waitForTimeout(1000)
  // the app may already be on its way to the sign-in page; where it ends is checked next
  await phone.goto(`${APP}/cafe`).catch(e => { if (!String(e).includes('interrupted by another navigation')) throw e })
  await isOut('signed out without internet: still signed out when it is back', phone)
  await t.tillSells(till)
})

run('phone unused for an hour, then signed out', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe'), out = await openMenu(phone)
  await hourPasses(phone)
  await out.click()
  await isOut('phone unused for an hour, then signed out: the phone shows the sign-in page', phone)
  await t.tillSells(till)
})

run('the server fails while signing out', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe'), out = await openMenu(phone)
  t.server.logoutFails = true
  await out.click()
  await isOut('the server fails while signing out: the phone shows the sign-in page', phone)
  await t.tillSells(till)
})

run('back and reload after signing out', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe')
  await (await openMenu(phone)).click()
  await at(phone, '/login')
  await phone.goto(`${APP}/cafe`)
  await isOut('back and reload after signing out: the back office stays closed', phone)
  await phone.goBack()
  await phone.waitForTimeout(1500)
  await phone.reload()
  await phone.waitForTimeout(1500)
  check('back and reload after signing out: nobody is signed in', !await stored(phone) && await me(phone).count() === 0, phone.url())
  await t.tillSells(till)
})

run('signed out, then in again', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/cafe')
  await (await openMenu(phone)).click()
  await at(phone, '/login')
  const go = phone.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }), pass = phone.locator('#login-password')
  await pass.waitFor()
  if (await go.isEnabled()) await go.click()
  await phone.getByLabel('อีเมล').fill(USER.email)
  await pass.fill('wrong')
  await go.click()
  await phone.waitForTimeout(1500)
  check('signed out, then in again: an empty form and a wrong password sign nobody in', new URL(phone.url()).pathname === '/login' && !await stored(phone), phone.url())
  await pass.fill(PASSWORD)
  await go.click()
  check('signed out, then in again: the right password does', await phone.waitForURL(u => u.pathname !== '/login').then(() => true, () => false) && !!await stored(phone), phone.url())
  await t.tillSells(till)
})

for (const [what, size, press] of [['tablet', TABLET, 'click'], ['phone, pressed twice', PHONE, 'dblclick']]) {
  const name = `invitation for another account on a signed-in ${what}`
  run(name, async t => {
    const till = await t.till(), device = await t.device('second', size, '/accept-invite?token=t30')
    const other = device.getByRole('button', { name: 'ออกจากระบบเพื่อใช้บัญชีอื่น' })
    await other.waitFor()
    await shot(device, `invitation-${size.width}`)
    await other[press]()
    check(`${name}: it offers to sign in`, await device.getByText('สมัครบัญชีใหม่').waitFor().then(() => true, () => false) && !await stored(device), device.url())
    await t.tillSells(till)
  })
}

run('signed out on a computer', async t => {
  const phone = await t.device('phone', PHONE, '/cafe'), pc = await t.device('pc', DESKTOP, '/cafe')
  await openMenu(phone)
  await (await openMenu(pc)).click()
  await isOut('signed out on a computer: the computer shows the sign-in page', pc)
  await hourPasses(phone)
  await phone.reload()
  const stays = await phone.locator('.cafe-sidebar').getByText(USER.email).first().waitFor({ state: 'attached' }).then(() => true, () => false)
  check('signed out on a computer: the phone is still signed in an hour later', stays && t.server.renewed.includes('phone'), phone.url())
})

run('sign out of all devices', async t => {
  const till = await t.till(), phone = await t.device('phone', PHONE, '/account/security')
  const all = phone.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' })
  await all.click()
  await phone.getByRole('button', { name: 'ยกเลิก' }).click()
  check('sign out of all devices: cancel ends nothing', t.server.live.size === 2 && !!await stored(phone))
  await all.click()
  await shot(phone, 'all-devices')
  await phone.getByRole('button', { name: 'ยืนยัน' }).click()
  await isOut('sign out of all devices: the phone shows the sign-in page', phone)
  await hourPasses(till)
  await till.reload()
  check('sign out of all devices: the till is signed out too', await at(till, '/login') && t.server.live.size === 0, till.url())
})

await Promise.all(Array.from({ length: 6 }, async () => { while (cases.length) await start(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
