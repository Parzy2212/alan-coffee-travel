// Visit statistics (migration 137) end to end, against a LOCAL database copy that has it, with invented visitors. Never the real project.
//   COPY_API=http://localhost:3219 COPY_JWT_SECRET=… node scripts/test-site-stats.mjs [http://localhost:3190] [shotsDir]
// The app is built and started as scripts/test-admin.mjs says (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999, STUB_PORT if
// another port was built in, SUPABASE_SERVICE_ROLE_KEY=local, ADMIN_PASSWORD=local-test). The site_ tables are emptied.
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { jwt } from './local-copy-browser.mjs'
import { isPrivatePath, isPublicPath, readBatch } from '../lib/site-stats.ts'

const APP = process.argv[2] ?? 'http://localhost:3190', SHOTS = process.argv[3], API = process.env.COPY_API ?? 'http://localhost:3219', STUB_PORT = Number(process.env.STUB_PORT ?? 54999)
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0, total = 0
const T = (name, ok, extra = '') => { total++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const sleep = ms => new Promise(ok => setTimeout(ok, ms))

// ── the rules on their own ──
const folders = readdirSync(new URL('../app', import.meta.url), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
const unsorted = folders.filter(f => !isPublicPath(`/${f}`) && !isPrivatePath(`/${f}`))
T('every folder of app/ is named as counted or as private', unsorted.length === 0, unsorted.join())
const view = { k: 'view', p: '/' }
for (const [name, body] of [
  ['no events', { c: {}, e: [] }], ['21 events', { c: {}, e: Array(21).fill(view) }], ['extra field in the batch', { c: {}, e: [view], id: 1 }],
  ['extra field in an event', { c: {}, e: [{ ...view, name: 'x' }] }], ['unknown kind', { c: {}, e: [{ k: 'buy', p: '/' }] }],
  ['unknown context', { c: { ip: '1' }, e: [view] }], ['a whole referrer address', { c: { ref: 'https://x.com/a?b=1' }, e: [view] }],
  ['a staff page', { c: {}, e: [{ k: 'view', p: '/pos' }] }], ['an error on a staff page', { c: {}, e: [{ k: 'error', p: '/admin', l: '404' }] }],
  ['a staff page in capitals (it carries an invitation code)', { c: {}, e: [{ k: 'error', p: '/Staff/verify/abc', l: '404' }] }],
  ['a query in the path', { c: {}, e: [{ k: 'view', p: '/map?q=1' }] }], ['a path too long', { c: {}, e: [{ k: 'view', p: `/map/${'a'.repeat(200)}` }] }],
  ['an e-mail address', { c: {}, e: [{ k: 'error', p: '/', l: 'js', t: 'cannot send to someone@example.com' }] }],
  ['a phone number', { c: {}, e: [{ k: 'click', p: '/', l: 'source', t: '020 5555 1234' }] }], ['a phone number as campaign', { c: { uc: '02055551234' }, e: [view] }],
  ['text too long', { c: {}, e: [{ k: 'click', p: '/', l: 'menu', t: 'a'.repeat(121) }] }], ['seconds too large', { c: {}, e: [{ k: 'engage', p: '/', n: 99999, s: 1 }] }],
]) T(`refused: ${name}`, readBatch(body) === null)
T('accepted: an ordinary batch', readBatch({ c: { lang: 'lo', w: '<480', ref: 'l.facebook.com' }, e: [view, { k: 'engage', p: '/food', n: 12, s: 50 }] }) !== null)

// ── the stand-in for Supabase ──
const stub = { fail: null, busy: 0, last: 0 }
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), chunks = []; for await (const c of req) chunks.push(c)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const json = (b, s = 200) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.method === 'OPTIONS') return json({})
  if (!u.pathname.startsWith('/rest/v1/')) return json([])
  if (u.pathname.includes('site_stats_add')) { stub.busy++; res.on('close', () => { stub.busy--; stub.last = Date.now() }) }
  if (stub.fail && u.pathname.includes(stub.fail)) return json({ message: 'fake outage' }, 500)
  const h = { authorization: `Bearer ${jwt({ role: req.headers.apikey === 'local' ? 'service_role' : 'anon' })}` }
  for (const k of ['accept', 'content-type', 'prefer', 'range']) if (req.headers[k]) h[k] = req.headers[k]
  const r = await fetch(API + u.pathname.slice(8) + u.search, { method: req.method, headers: h, body: chunks.length ? Buffer.concat(chunks) : undefined })
  res.writeHead(r.status, { ...cors, 'content-type': r.headers.get('content-type') ?? 'application/json' }); res.end(Buffer.from(await r.arrayBuffer()))
})
await new Promise(ok => server.listen({ port: STUB_PORT, host: '127.0.0.1', exclusive: true }, ok))

const db = async (path, method = 'GET', body, role = 'postgres') => {
  const r = await fetch(`${API}/${path}`, { method, headers: { authorization: `Bearer ${jwt({ role })}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: body && JSON.stringify(body) })
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t}`); return t ? JSON.parse(t) : null
}
const events = () => db('site_events?select=*&order=id')
// a busy computer is slower: wait for what must come (at most 15 s), not for a number of seconds
const eventsWith = async found => { for (const end = Date.now() + 15000; ; await sleep(200)) { const got = await events(); if (got.some(found) || Date.now() > end) return got } }
const bots = async () => (await db('site_bots?select=n')).reduce((n, r) => n + r.n, 0)
const report = (days = 7, area = 'travel') => db('rpc/site_stats_report', 'POST', { p_area: area, p_days: days }, 'service_role')
// what the page before sent may still be on its way: emptying too early would count it in the next case
const quiet = async () => { while (stub.busy || Date.now() - stub.last < 2000) await sleep(100) }
const empty = async () => {
  await quiet()
  for (const q of ['site_events?id=gt.0', 'site_rate?n=gt.-1', 'site_salt?day=not.is.null', 'site_bots?n=gt.-1', 'site_areas?area=neq.travel']) await db(q, 'DELETE')
  await db('site_targets?area=eq.travel&key=eq.visitors_per_day', 'PATCH', { value: 30 }); await db('site_targets?area=eq.travel&key=eq.contacts_30d', 'PATCH', { value: 15 })
}
await empty()

// ── the route ──
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const FB_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0]'
const send = (body, { ip = '203.0.113.1', ua = PHONE_UA, headers = {}, country = 'LA' } = {}) => fetch(`${APP}/api/track`, {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', origin: APP, 'user-agent': ua, 'cf-connecting-ip': ip, 'cf-ipcountry': country, ...headers },
}).then(r => r.status)
const one = { c: { lang: 'en' }, e: [view] }
for (const [name, body, how, want] of [
  ['form type of another site', one, { headers: { 'content-type': 'text/plain' } }, 415], ['another site', one, { headers: { origin: 'https://example.com' } }, 403],
  ['no origin', one, { headers: { origin: '' } }, 403], ['browser says cross-site', one, { headers: { 'sec-fetch-site': 'cross-site' } }, 403],
  ['not JSON', 'x', {}, 400], ['unknown field', { c: {}, e: [{ ...view, x: 1 }] }, {}, 400], ['too large', { c: {}, e: [view], pad: 'x'.repeat(7000) }, {}, 413],
]) { const got = await send(body, how); T(`route refuses ${name}`, got === want, got) }
T('route: cannot be read', (await fetch(`${APP}/api/track`)).status === 405)
T('route: Do Not Track is left alone', await send(one, { headers: { dnt: '1' } }) === 204)
T('route: Global Privacy Control is left alone', await send(one, { headers: { 'sec-gpc': '1' } }) === 204)
T('route: nothing of the above was stored', (await events()).length === 0 && await bots() === 0)
for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', PHONE_UA.replace('Chrome', 'HeadlessChrome'), 'curl/8.4.0 and a longer name']) await send(one, { ua })
await send({ c: { wd: true }, e: [view] })
T('bots: counted apart, none stored as visits', await bots() === 4 && (await events()).length === 0, await bots())
await send({ c: {}, e: [view, { k: 'alive', p: '/' }] }, { ua: 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' })
T('a CUBOT telephone is not a bot', (await events()).length === 2 && await bots() === 4)

// ── a day counted by hand ──
await empty()
const A = { ip: '203.0.113.10', ua: PHONE_UA }, B = { ip: '203.0.113.11', ua: PC_UA }, C = { ip: '203.0.113.12', ua: FB_UA, country: 'TH' }, D = { ip: '2001:db8:aa:bb:1:2:3:4', ua: PHONE_UA, country: 'TH' }
const statuses = []
// A: from Facebook, reads two pages, asks on WhatsApp
statuses.push(await send({ c: { lang: 'lo', bl: 'lo', w: '<480', net: '3g', ref: 'l.facebook.com', ret: false }, e: [view, { k: 'alive', p: '/' }, { k: 'engage', p: '/', n: 20, s: 60 }] }, A))
statuses.push(await send({ c: { lang: 'lo' }, e: [{ k: 'view', p: '/destinations/test-falls' }, { k: 'engage', p: '/destinations/test-falls', n: 40, s: 90 }, { k: 'photo', p: '/destinations/test-falls' }, { k: 'click', p: '/destinations/test-falls', l: 'whatsapp' }] }, A))
// B: a QR code, opens the map and a pin
statuses.push(await send({ c: { lang: 'en', bl: 'en', w: '1024-1439', us: 'qr-shop', um: 'print', uc: 'door', ret: false }, e: [{ k: 'view', p: '/map' }, { k: 'pin', p: '/map', t: 'test-falls' }, { k: 'engage', p: '/map', n: 30, s: 100 }, { k: 'vital', p: '/map', l: 'LCP', n: 3000 }] }, B))
// C: opens one page and leaves at once
statuses.push(await send({ c: { lang: 'th', ret: false }, e: [view, { k: 'vital', p: '/', l: 'LCP', n: 1000 }] }, C))
// D: came before, reads history, calls
statuses.push(await send({ c: { lang: 'th', bl: 'th', ret: true }, e: [{ k: 'view', p: '/history' }, { k: 'alive', p: '/history' }, { k: 'click', p: '/history', l: 'phone' }, { k: 'error', p: '/history', l: 'js', t: 'x is not a function' }] }, D))
statuses.push(await send({ c: {}, e: [{ k: 'error', p: '/no-such-page', l: '404' }] }, D))
// A again after 40 quiet minutes: a second visit, still one visitor
// ids are only 64 bits of a hash and can pass what a JavaScript number holds: ask for them as text
const aRow = (await db('site_events?select=v:visitor::text&target=is.null&path=eq./destinations/test-falls&limit=1'))[0].v
await db(`site_events?visitor=eq.${aRow}`, 'PATCH', { at: new Date(Date.now() - 40 * 60_000).toISOString() })
statuses.push(await send({ c: { lang: 'lo', ret: false }, e: [{ k: 'view', p: '/food' }, { k: 'alive', p: '/food' }] }, A))
T('hand day: every batch accepted', statuses.every(s => s === 204), statuses.join())
const all = await events()
T('events arrive once', all.length === 20, all.length)
T('no address is stored anywhere', !/203\.0\.113|2001:db8/.test(JSON.stringify([all, await db('site_rate?select=*'), await db('site_salt?select=*')])))
let r = await report(1)
const c = r.current
T('visitors 3 (the one who left at once apart)', c.visitors === 3 && c.silent_visits === 1, JSON.stringify(c))
T('visits 4, pages 5, back again 1', c.visits === 4 && c.views === 5 && c.returning_visitors === 1, JSON.stringify(c))
T('visits that made contact 2', c.contact_visits === 2 && c.contact_actions === 2, JSON.stringify(c))
const list = (name) => Object.fromEntries((r.lists[name] ?? []).map(x => [x.name, x.n]))
T('where from', JSON.stringify(list('sources')) === JSON.stringify({ '': 2, 'l.facebook.com': 1, 'qr-shop': 1 }), JSON.stringify(list('sources')))
T('countries per visit', list('countries').LA === 3 && list('countries').TH === 1, JSON.stringify(list('countries')))
T('devices per visit', list('devices').mobile === 3 && list('devices').desktop === 1, JSON.stringify(list('devices')))
const page = name => r.pages.find(p => p.name === name)
T('pages: reading time and who went on to contact', page('/destinations/test-falls').seconds === 40 && page('/destinations/test-falls').contacted === 1 && page('/').contacted === 1 && page('/').n === 1 && page('/map').contacted === 0, JSON.stringify(r.pages))
T('path seen → map → contact', JSON.stringify(r.funnel) === JSON.stringify({ map: 1, visits: 4, contact: 2, contact_after_map: 0 }), JSON.stringify(r.funnel))
T('problems: the missing page and the script error', r.problems.length === 2 && r.problems.some(p => p.label === '404' && p.path === '/no-such-page') && r.problems.some(p => p.target === 'x is not a function'), JSON.stringify(r.problems))
T('speed is the 3-in-4 value of all loads', r.speed.find(x => x.label === 'LCP' && x.path === null)?.p75 === 2500, JSON.stringify(r.speed))
T('first day: nothing to compare with', r.comparable === false && r.next_step.full_days === 0)

// ── two areas add up without counting a person twice ──
await db('site_areas', 'POST', { area: 'stays' })
const bRow = (await db('site_events?select=v:visitor::text,visit,day&path=eq./map&limit=1'))[0]
await db('site_events', 'POST', [{ day: bRow.day, area: 'stays', visitor: bRow.v, visit: bRow.visit, kind: 'view', path: '/map' }])
const [t, s, both] = [await report(1, 'travel'), await report(1, 'stays'), await report(1, null)]
T('areas: together is counted from the events', t.current.visitors === 3 && s.current.visitors === 1 && both.current.visitors === 3 && both.current.views === 6, JSON.stringify([t.current, s.current, both.current]))
T('areas: the same shape for each and for all', [s, both].every(x => Object.keys(x).join() === Object.keys(t).join()))
await db('site_events?area=eq.stays', 'DELETE'); await db('site_areas?area=eq.stays', 'DELETE')

// ── earlier days, for the comparison and the chart ──
const day = back => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(Date.now() - back * 86_400_000)
const past = (back, who, more = []) => [{ kind: 'view', path: '/' }, { kind: 'alive', path: '/' }, ...more].map(e => ({ day: day(back), area: 'travel', visitor: back * 10 + who, visit: 100000 + back * 100 + who, label: null, ...e }))
await db('site_events', 'POST', [8, 9, 10].flatMap(back => past(back, 1)).concat(past(20, 3), past(2, 2, [{ kind: 'click', path: '/', label: 'whatsapp' }])).map(e => ({ label: null, ...e })))
r = await report(7)
T('7 days against the 7 before', r.comparable && r.current.visitors === 4 && r.previous.visitors === 3 && r.current.contact_visits === 3, JSON.stringify([r.current, r.previous]))
T('chart has one bar a day, equal to the hand count', r.days.length === 7 && r.days.find(d => d.day === day(0)).visitors === 3 && r.days.find(d => d.day === day(2)).visitors === 1 && r.days.find(d => d.day === day(1)).visitors === 0, JSON.stringify(r.days))
T('next step counts full days before today', r.next_step.full_days === 19 && r.next_step.last30.visitors === 5, JSON.stringify(r.next_step))

// ── who may not read or write ──
for (const role of ['anon', 'authenticated']) for (const [name, path, method, body] of [
  ['events', 'site_events?select=*'], ['salt', 'site_salt?select=*'], ['report', 'rpc/site_stats_report', 'POST', { p_area: null, p_days: 7 }],
  ['add', 'rpc/site_stats_add', 'POST', { p_ip: 'x', p_ua: 'x', p_bot: false, p_info: {}, p_events: [{ k: 'view', p: '/', a: 'travel' }] }],
  ['write a row', 'site_events', 'POST', { day: day(0), area: 'travel', visitor: 1, visit: 1, kind: 'view', path: '/' }],
  ['set a threshold', 'rpc/site_stats_set_target', 'POST', { p_area: 'travel', p_key: 'contacts_30d', p_value: 1 }],
]) T(`${role}: ${name} refused`, await db(path, method, body, role).then(() => false, e => /40[13]|permission denied/.test(e.message)))
const admin = (body, cookie) => fetch(`${APP}/api/admin/db/stats`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })
T('admin route without a login is refused', (await admin({ action: 'report', area: null, days: 7 })).status === 401 && (await admin({ action: 'report', area: null, days: 7 }, 'admin_session=v1.1.2.x.y')).status === 401)

// ── the limit ──
const twenty = { c: {}, e: Array(20).fill(view) }, flood = []
if (new Date().getSeconds() > 45) await sleep((61 - new Date().getSeconds()) * 1000) // the count is per clock minute
for (let i = 0; i < 7; i++) flood.push(await send(twenty, { ip: '203.0.113.99', ua: `${PHONE_UA} ${i}` }))
T('rate limit: 120 a minute from one address, whatever it calls itself', flood.join() === '204,204,204,204,204,204,429', flood.join())

// ── real browsers ──
// Nothing outside this computer is reached. Not with context.route: intercepting requests makes Chrome drop the ones a
// page sends while it is being left, which is how reading time is sent.
// The phone's name is given to the whole browser too: what a page sends while it is being left carries the browser's own
// name (HeadlessChrome, a bot), not the one of the context.
const browser = await chromium.launch({ channel: 'chrome', args: [`--user-agent=${PHONE_UA}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost'] })
async function visitor({ w = 390, dnt = false, gpc = false, off = false, ua = PHONE_UA } = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: w < 700 ? 800 : 900 }, userAgent: ua, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Asia/Vientiane' })
  await context.addInitScript(([dnt, gpc, off]) => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false }) // or every test visitor is a bot
    if (dnt) Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' })
    if (gpc) Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true })
    if (off) localStorage.setItem('alan_stats_off', '1')
  }, [dnt, gpc, off])
  const page = await context.newPage()
  page.tracked = []; page.errors = []
  page.on('pageerror', e => page.errors.push(e.message))
  context.on('request', q => { if (q.url().endsWith('/api/track')) page.tracked.push(q.method()) })
  context.on('page', other => { if (other !== page) void other.close() }) // links that open a new tab
  return page
}
await empty()
{
  const p = await visitor()
  await p.goto(`${APP}/?utm_source=poster&utm_campaign=2027&name=secret`, { referer: 'https://www.google.com/search?q=private+words', waitUntil: 'load' })
  await p.waitForTimeout(4000) // the large picture counts for speed only until the first touch
  await p.mouse.move(100, 300); await p.mouse.wheel(0, 2500); await p.waitForTimeout(1200)
  await p.locator('main a[href*="wa.me"]').first().click()
  await p.locator('nav button[aria-expanded]').click()
  await p.getByRole('button', { name: 'ລາວ' }).filter({ visible: true }).click()
  await p.waitForTimeout(400)
  await p.goto(`${APP}/about`, { waitUntil: 'load' }) // leaving sends what is left
  await eventsWith(e => e.kind === 'view' && e.path === '/about'); await p.waitForTimeout(500) // and nothing twice
  const got = await events(), kinds = got.map(e => `${e.kind}:${e.path}${e.label ? `:${e.label}` : ''}`)
  for (const want of ['view:/', 'alive:/', 'click:/:whatsapp', 'lang:/:lo', 'engage:/', 'view:/about']) T(`browser: ${want} arrived`, kinds.includes(want), kinds.join(' '))
  T('browser: page views once each', kinds.filter(k => k === 'view:/').length === 1 && kinds.filter(k => k === 'view:/about').length === 1, kinds.join(' '))
  const info = got.find(e => e.info)?.info ?? {}
  T('browser: only the other site\'s name and our utm words', info.ref === 'www.google.com' && info.us === 'poster' && info.uc === '2027' && !JSON.stringify(got).match(/private|secret/), JSON.stringify(info))
  T('browser: device and screen', info.dev === 'mobile' && info.br === 'Chrome' && info.os === 'Android' && info.w === '<480' && info.ret === false, JSON.stringify(info))
  const engaged = got.find(e => e.kind === 'engage' && e.path === '/')
  T('browser: reading seconds and how far down', engaged?.n >= 1 && engaged.n <= 30 && engaged.scroll > 40, JSON.stringify(engaged))
  T('browser: speed measured', got.some(e => e.kind === 'vital' && e.label === 'LCP') && got.some(e => e.kind === 'vital' && e.label === 'TTFB'), kinds.join(' '))
  T('browser: no cookie, only the first day and the language kept', (await p.context().cookies()).length === 0
    && await p.evaluate(() => Object.keys(localStorage).filter(k => k !== 'alan_lang').join()) === 'alan_seen')
  T('browser: no page error', p.errors.length === 0, p.errors.join())
  await p.context().close()
}
await empty()
{
  const p = await visitor()
  await p.goto(`${APP}/no-such-page`); await eventsWith(e => e.kind === 'error'); await quiet()
  const got = await events()
  T('404: reported as a problem, not as a page view', got.some(e => e.kind === 'error' && e.label === '404' && e.path === '/no-such-page') && !got.some(e => e.kind === 'view'), JSON.stringify(got.map(e => e.kind)))
  await p.context().close()
}
await empty()
{
  const p = await visitor()
  await p.goto(`${APP}/map`, { waitUntil: 'load' })
  const zoom = p.locator('.leaflet-control-zoom-in'); await zoom.click(); await zoom.click()
  await eventsWith(e => e.kind === 'alive'); await quiet()
  const got = await events()
  T('the + of the map is no link to the map', got.some(e => e.kind === 'alive') && !got.some(e => e.kind === 'click'), JSON.stringify(got.map(e => [e.kind, e.label])))
  // leaving the page sends its reading time: wait for it, or it lands in the emptied tables of the next case
  await p.goto('about:blank'); T('leaving the map says how long it was read', (await eventsWith(e => e.kind === 'engage')).some(e => e.kind === 'engage' && e.path === '/map'))
  await p.context().close()
}
await empty()
{
  const p = await visitor()
  for (const path of ['/pos', '/cafe', '/owner', '/queue', '/staff', '/login', '/signup', '/admin/login', '/shop/team', '/account/profile', '/pos-product', '/dashboard']) {
    await p.goto(APP + path, { waitUntil: 'load' }); await p.mouse.move(50, 50); await p.waitForTimeout(300)
  }
  await p.goto('about:blank'); await p.waitForTimeout(500)
  const rows = await events(); T('staff and account pages send nothing', p.tracked.length === 0 && rows.length === 0, `sent by this browser: ${p.tracked.length}, saved: ${JSON.stringify(rows.map(e => [e.kind, e.path, e.label]))}`)
  await p.context().close()
}
for (const [name, how] of [['Do Not Track', { dnt: true }], ['Global Privacy Control', { gpc: true }], ['the owner\'s switch', { off: true }]]) {
  const p = await visitor(how)
  await p.goto(APP + '/'); await p.mouse.move(100, 100); await p.mouse.wheel(0, 500); await p.waitForTimeout(2000); await p.goto(APP + '/about'); await p.waitForTimeout(500)
  T(`${name}: the browser sends nothing and remembers nothing`, p.tracked.length === 0 && await p.evaluate(() => !localStorage.getItem('alan_seen')), p.tracked.length)
  await p.context().close()
}
for (const [name, break_] of [
  ['the database is down', async () => { stub.fail = 'site_stats_add' }],
  ['the route does not answer', async p => p.context().route('**/api/track', () => {})],
  ['the line is cut', async p => p.context().route('**/api/track', route => route.abort())],
]) {
  const p = await visitor()
  await p.addInitScript(() => { navigator.sendBeacon = () => false }) // the other way of sending must fail as quietly
  await break_(p)
  await p.goto(APP + '/', { waitUntil: 'load' }); await p.mouse.move(100, 100); await p.waitForTimeout(2200)
  await p.locator('main a[href="/destinations"]').first().click(); await p.waitForURL(/destinations/)
  await p.waitForTimeout(500)
  T(`${name}: the page works as before`, p.errors.length === 0 && await p.locator('h1').count() > 0 && p.tracked.length > 0, p.errors.join() || p.tracked.length)
  stub.fail = null
  await p.context().close()
}
{
  const times = async how => {
    const list = []
    for (let i = 0; i < 7; i++) {
      const p = await visitor(how)
      await p.goto(APP + '/', { waitUntil: 'load' })
      list.push(await p.evaluate(() => performance.getEntriesByType('navigation')[0].loadEventEnd))
      await p.context().close()
    }
    return Math.round(list.sort((a, b) => a - b)[3])
  }
  const off = await times({ off: true }), on = await times({})
  T(`page load not slower with counting (middle of 7: ${on} ms with, ${off} ms without)`, on <= off + 150)
  const p = await visitor()
  await p.goto(APP + '/', { waitUntil: 'load' })
  const early = p.tracked.length
  T('nothing is sent before the page has loaded', early === 0, early)
  await p.context().close()
}

// ── /admin ──
const sample = async () => {
  await empty()
  const pages = ['/', '/destinations', '/destinations/test-falls', '/history', '/food', '/map']
  const rows = []
  for (let back = 0; back < 45; back++) for (let who = 1; who <= 6 + (back * 7) % 9; who++) {
    const base = { day: day(back), area: 'travel', visitor: back * 1000 + who, visit: 200000 + back * 100 + who, label: null, target: null, n: null, scroll: null, info: null }
    const path = pages[(who + back) % pages.length]
    rows.push({ ...base, kind: 'view', path, info: { cc: ['LA', 'LA', 'TH', 'US', 'VN'][who % 5], city: 'Attapeu', lang: ['lo', 'th', 'en'][who % 3], bl: ['lo', 'th', 'en'][who % 3], dev: who % 4 ? 'mobile' : 'desktop', br: who % 3 ? 'Chrome' : 'Facebook app', os: who % 4 ? 'Android' : 'Windows', w: who % 4 ? '<480' : '1440+', net: '4g', ref: ['l.facebook.com', 'www.google.com', undefined][who % 3], ret: who % 5 === 0 } },
      { ...base, kind: 'alive', path }, { ...base, kind: 'engage', path, n: 20 + who * 9, scroll: 40 + (who * 11) % 60 })
    if (who % 3 === 0) rows.push({ ...base, kind: 'view', path: '/map' }, { ...base, kind: 'pin', path: '/map', target: 'test-falls' })
    if (who % 6 === 0) rows.push({ ...base, kind: 'click', path: '/map', label: 'whatsapp' })
    if (who % 8 === 1) rows.push({ ...base, kind: 'click', path, label: 'menu', target: '/map' })
    if (who === 2) rows.push({ ...base, kind: 'vital', path: '/map', label: 'LCP', n: 3100 }, { ...base, kind: 'vital', path: '/map', label: 'INP', n: 120 })
    if (who === 3 && back < 3) rows.push({ ...base, kind: 'error', path: '/old-link', label: '404' })
  }
  await db('site_events', 'POST', rows)
}
async function ownerPage(w) {
  const p = await visitor({ w, ua: w < 700 ? PHONE_UA : PC_UA })
  await p.goto(`${APP}/admin/login`)
  await p.locator('input[type=password]').fill('local-test'); await p.locator('input[type=password]').press('Enter')
  await p.waitForURL(u => u.pathname === '/admin', { timeout: 20000 })
  return p
}
const tab = p => p.locator('nav button', { hasText: 'สถิติ' }).click()
const shot = async (p, name) => {
  if (!SHOTS) return
  // every picture says it shows made-up numbers
  await p.evaluate(() => { if (document.getElementById('sample')) return; const d = document.createElement('div'); d.id = 'sample'; d.textContent = 'ตัวอย่าง — ตัวเลขสมมติ'; d.style.cssText = 'position:fixed;top:4px;left:90px;z-index:99;background:#f2b866;color:#15120a;font:600 13px sans-serif;padding:3px 10px;border-radius:6px'; document.body.append(d) })
  await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}
const part = (p, name) => p.locator(`[data-part="${name}"]`)
{
  await empty()
  const p = await ownerPage(390)
  await tab(p); await p.getByText('ยังไม่มีข้อมูล').first().waitFor()
  T('dashboard: empty state before anything is collected', await part(p, 'visitors').count() === 0)
  await shot(p, 'empty-390')
  stub.fail = 'site_stats_report'
  await p.getByRole('button', { name: 'โหลดใหม่' }).click(); await p.getByText('อ่านสถิติไม่ได้').waitFor()
  T('dashboard: when the numbers cannot be read, no number is shown', await part(p, 'visitors').count() === 0 && await part(p, 'sentence').count() === 0 && await p.getByText('ยังไม่มีข้อมูล').count() === 0)
  await shot(p, 'cannot-read-390')
  stub.fail = null
  await sample()
  await p.getByRole('button', { name: 'โหลดใหม่' }).click(); await part(p, 'sentence').waitFor()
  r = await report(7)
  const shown = async name => Number((await part(p, name).locator('b').first().innerText()).replace(/,/g, ''))
  // counted here from the same made-up visitors: day `back` has 6 + (back*7)%9 of them, every sixth asks
  const per = back => 6 + (back * 7) % 9, week = [0, 1, 2, 3, 4, 5, 6]
  const visitors = week.reduce((n, b) => n + per(b), 0), contacts = week.reduce((n, b) => n + Math.floor(per(b) / 6), 0)
  const views = week.reduce((n, b) => n + per(b) + Math.floor(per(b) / 3), 0)
  T(`dashboard: visitors, pages and contacts equal the hand count (${visitors}, ${views}, ${contacts})`, await shown('visitors') === visitors && await shown('views') === views && await shown('contact_visits') === contacts, `${await shown('visitors')} ${await shown('views')} ${await shown('contact_visits')}`)
  T('dashboard: one sentence on top', (await part(p, 'sentence').innerText()).includes(`${visitors} คน`))
  T('dashboard: nothing wider than the phone', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot(p, 'week-390')
  const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /CSV/ }).click()])
  const csv = readFileSync(await file.path(), 'utf8')
  T('CSV download holds the same numbers', csv.startsWith('\ufeff') && csv.includes(`รวม,ผู้เข้าชม (ประมาณ),${visitors}`), csv.slice(0, 200))
  await part(p, 'next-step').getByRole('button', { name: 'เปลี่ยนเกณฑ์' }).first().click()
  await part(p, 'next-step').locator('input').fill('5'); await part(p, 'next-step').getByRole('button', { name: 'บันทึกเกณฑ์' }).click()
  await part(p, 'next-step').getByText('/ 5', { exact: false }).waitFor()
  T('a threshold the owner types is saved', (await db('site_targets?key=eq.visitors_per_day&select=value'))[0].value === 5)
  for (const days of ['วันนี้', '30 วัน', '90 วัน']) {
    await p.getByRole('button', { name: days, exact: true }).click(); await part(p, 'sentence').waitFor()
    T(`dashboard: ${days} opens`, (await part(p, 'sentence').innerText()).length > 10)
  }
  await shot(p, '90days-390')
  await p.getByRole('switch', { name: /ไม่นับเครื่องนี้/ }).click()
  await empty()
  await p.goto(APP + '/'); await p.mouse.move(100, 100); await p.waitForTimeout(2000); await p.goto(APP + '/about'); await p.waitForTimeout(800)
  T('the switch in /admin stops counting this device', (await events()).length === 0)
  T('dashboard: no page error', p.errors.length === 0, p.errors.join())
  await p.context().close()
}
{
  await sample()
  const p = await ownerPage(1366)
  await tab(p); await part(p, 'sentence').waitFor()
  await shot(p, 'week-1366')
  await p.setViewportSize({ width: 320, height: 700 })
  const fits = () => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('nav button')].every(b => b.scrollWidth <= b.clientWidth)
  T('six tabs fit a 320 px phone', await p.waitForFunction(fits, null, { timeout: 5000 }).then(() => true, () => false),
    await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, ...[...document.querySelectorAll('nav button')].map(b => `${b.innerText} ${b.scrollWidth}/${b.clientWidth}`)].join(' | ')))
  await shot(p, 'week-320')
  await p.context().close()
}

await empty()
await browser.close()
server.close(); server.closeAllConnections()
console.log(bad ? `${bad} of ${total} FAILED` : `all ${total} passed`)
process.exit(bad ? 1 : 0)
