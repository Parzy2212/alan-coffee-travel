// Browser harness for UI tests against a LOCAL database copy (never the real project).
// The app is built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 ; this file answers that address:
// /rest/v1 goes to a local PostgREST over the copy, /auth/v1 signs in any user of the copy, anything else off
// localhost is aborted and listed in `leaks`.
// Needs: COPY_API (http://localhost:3212) and COPY_JWT_SECRET (the secret that PostgREST was started with).
import { createHmac } from 'node:crypto'
import { chromium } from 'playwright-core'

export const STUB = 'stub.localhost:54999'
const API = process.env.COPY_API ?? 'http://localhost:3212'
const SECRET = process.env.COPY_JWT_SECRET
if (!SECRET) throw new Error('COPY_JWT_SECRET is not set')
if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(API)) throw new Error('COPY_API must be a local address')

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
export function jwt(claims) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 36000, ...claims })}`
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`
}
export function sessionOf({ id, email }) {
  const user = { id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, email_confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' }
  const access_token = jwt({ sub: id, email, role: 'authenticated', aud: 'authenticated' })
  return { access_token, token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, refresh_token: 'local', user }
}
export async function rpcAs(user, fn, args = {}) {
  const r = await fetch(`${API}/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${user ? sessionOf(user).access_token : jwt({ role: 'anon' })}` }, body: JSON.stringify(args) })
  return { status: r.status, body: r.status === 204 ? null : await r.json() }
}

export const launch = () => chromium.launch({ channel: 'chrome' })

// users: { email: { id, email } } who may sign in with any password.
// intercept(url, request) may return { status, body } to answer instead of the copy, or 'hang' to never answer.
export async function openContext(browser, { size = { width: 1366, height: 768 }, users = {}, signedIn = null, storage = {}, intercept, touch = size.width < 500, serviceWorkers = 'block' } = {}) {
  const leaks = [], errors = [], calls = []
  const context = await browser.newContext({ timezoneId: 'Asia/Vientiane', viewport: size, serviceWorkers, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch && size.width < 500 ? 2 : 1 })
  // shop.localhost: the app under a name where sw.js does its work (it stays out of the way on plain localhost)
  await context.route(u => !['localhost', 'shop.localhost'].includes(u.hostname), async route => {
    const q = route.request(), u = new URL(q.url())
    if (u.host !== STUB) { if (u.hostname !== 'www.googletagmanager.com') leaks.push(u.href); return route.abort() }
    calls.push(`${q.method()} ${u.pathname}`)
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
    const json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const own = await intercept?.(u, q)
    if (own === 'hang') return
    if (own) return json(own.body, own.status)
    if (u.pathname === '/auth/v1/token') {
      const who = users[q.postDataJSON()?.email]
      return who ? json(sessionOf(who)) : json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
    }
    if (u.pathname === '/auth/v1/user') {
      const sub = JSON.parse(Buffer.from((q.headers().authorization ?? '').split('.')[1] ?? 'e30', 'base64url')).sub
      const who = [...Object.values(users), signedIn].find(x => x?.id === sub)
      return who ? json(sessionOf(who).user) : json({ msg: 'no user' }, 401)
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors })
    if (!u.pathname.startsWith('/rest/v1/')) return json([])
    const h = { ...q.headers() }; delete h.host; delete h['content-length']
    // the app sends its public key when nobody is signed in; the copy knows only signed tokens
    if (!/^Bearer .+\..+\..+$/.test(h.authorization ?? '')) h.authorization = `Bearer ${jwt({ role: 'anon' })}`
    const r = await fetch(API + u.pathname.slice('/rest/v1'.length) + u.search, { method: q.method(), headers: h, body: q.postDataBuffer() ?? undefined })
    const out = Object.fromEntries([...r.headers].filter(([k]) => !['content-encoding', 'transfer-encoding', 'content-length'].includes(k)))
    return route.fulfill({ status: r.status, headers: { ...out, ...cors }, body: Buffer.from(await r.arrayBuffer()) })
  })
  await context.addInitScript(([s, store]) => {
    if (location.protocol === 'about:') return // a blank page has no storage
    localStorage.setItem('alan_intro', new Date().toDateString()) // the opening has its own test: test-app-intro.mjs
    if (s && !sessionStorage.getItem('__seeded')) localStorage.setItem('alan_pos_session', s)
    if (!sessionStorage.getItem('__seeded')) for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v)
    sessionStorage.setItem('__seeded', '1')
    window.__prints = 0; window.print = () => { window.__prints++ }
  }, [signedIn ? JSON.stringify(sessionOf(signedIn)) : null, storage])
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(String(e)))
  return { context, page, leaks, errors, calls }
}
