// Google Analytics counts the visitor pages only: nothing from a staff page, and never an address with a code in it.
// No database and no internet: Google's script is replaced by a small one that sends what the real one sends (the page's
// address, the page before it, and again when the address changes without a page load).
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999:  node scripts/test-fault-11.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
process.env.COPY_JWT_SECRET ??= 'nobody signs in here'
const { launch, openContext } = await import('./local-copy-browser.mjs')
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const CODE = 'SECRETCODE11'
const PHONE = { width: 393, height: 830 }, DESKTOP = { width: 1366, height: 768 }
const CODES = { 'invitation link': `/accept-invite?token=${CODE}`, 'sign-in with an invitation': `/login?invite=${CODE}`, 'sign-up with an invitation': `/signup?invite=${CODE}`, 'clock-in code': `/staff/verify/${CODE}`, 'clock-in code typed with a capital': `/Staff/verify/${CODE}`, 'invitation link without its code': '/accept-invite', 'invitation link with a letter written as %61': `/%61ccept-invite?token=${CODE}`, 'mistyped invitation link': `/accept-invites?token=${CODE}` }
// "not found" everywhere. Not the capital one: Cloudflare does not tell capitals apart and opens the real clock-in page there.
const NOT_FOUND = CODES['mistyped invitation link']
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

const FAKE_GTAG = `(() => {
  const id = new URL(document.currentScript.src).searchParams.get('id')
  const send = (en, dr) => { if (window['ga-disable-' + id] !== true) fetch('https://www.google-analytics.com/g/collect?' + new URLSearchParams({ tid: id, en, dl: location.href, dr }), { mode: 'no-cors' }).catch(() => {}) }
  let at = location.href
  const moved = () => { if (location.href !== at) { const from = at; at = location.href; send('page_view', from) } }
  for (const f of ['pushState', 'replaceState']) { const real = history[f]; history[f] = function () { const r = real.apply(this, arguments); moved(); return r } }
  addEventListener('popstate', moved)
  addEventListener('click', () => send('click', document.referrer))
  send('page_view', document.referrer)
})()`

const browser = await launch()
const cases = []
const run = (...a) => cases.push(a)
async function start(name, size, steps) {
  const { page, context } = await openContext(browser, { size, intercept: () => ({ status: 200, body: [] }) })
  const google = [], outside = []
  let slow = 0
  context.on('request', q => {
    const u = new URL(q.url())
    if (!/(^|\.)localhost$/.test(u.hostname) && decodeURIComponent(u.href).concat(q.postData() ?? '').includes(CODE)) outside.push(decodeURIComponent(u.href))
  })
  await context.route(/^https:\/\/([a-z0-9-]+\.)*(googletagmanager|google-analytics|google|doubleclick)\.(com|net)\//, async r => {
    const u = r.request().url()
    google.push({ url: u, page: new URL(page.url()).pathname })
    if (slow && u.includes('/gtag/js')) await new Promise(done => setTimeout(done, slow))
    return u.includes('/gtag/js') ? r.fulfill({ contentType: 'text/javascript', body: FAKE_GTAG }) : r.fulfill({ status: 204 })
  })
  // `next start` on a work copy cannot show this page (made per request on the edge runtime, bare error 500). There another
  // staff page answers at its address: what is tested sits in the layout around every page and reads the address.
  await context.route(APP + CODES['clock-in code'], async r => {
    const real = await r.fetch()
    return r.fulfill({ response: real.status() === 500 ? await r.fetch({ url: APP + '/forgot-password' }) : real })
  })
  page.setDefaultTimeout(9000)
  const t = {
    page, context, google,
    slowGoogle: ms => { slow = ms },
    open: async path => {
      await page.goto(APP + path, { waitUntil: 'load' })
      // what the app itself shows, also when it says that the database does not answer; the server's bare error has no script of ours
      await page.waitForFunction(() => document.querySelector('script[src*="/_next/static/"]') && document.body.innerText.trim())
    },
    settle: () => page.waitForTimeout(2000), // the script is asked for when the page has nothing else to do
    views: () => google.filter(g => g.url.includes('/g/collect')).map(g => new URL(g.url).searchParams.get('dl').replace(APP, '')),
    nothing: what => check(what, google.length === 0, google.map(g => g.url).join(' | ').slice(0, 300)),
    noCode: what => check(what, outside.length === 0, outside.join(' | ').slice(0, 300)),
    counted: async path => { for (let i = 0; i < 40 && !t.views().includes(path); i++) await page.waitForTimeout(200); return t.views().includes(path) },
    shot: async n => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` }) },
  }
  try { await steps(t) } catch (e) { check(`${name}: finished`, false, String(e).slice(0, 200)) } finally { await context.close() }
}
// what a link inside the app does: the address changes, the page is not loaded again
const move = (page, to) => page.evaluate(p => window.next.router.push(p), to)

// not the homepage: its server part needs a database, so here it shows the error page
for (const [i, path] of ['/history', '/destinations', '/about', '/map'].entries()) {
  const name = `visitor page ${path} is counted`
  run(name, i % 2 ? DESKTOP : PHONE, async t => { await t.open(path); check(name, await t.counted(path), JSON.stringify(t.google)); await t.shot(`visitor-${i}`) })
}

const STAFF = ['/pos', '/cafe', '/shop/settings', '/staff', '/queue', '/owner', '/login', '/signup', '/forgot-password', '/onboarding', '/account/profile', '/dashboard', '/pos-product', '/admin/login']
for (const [i, path] of STAFF.entries()) {
  const name = `staff page ${path} sends nothing`
  run(name, i % 2 ? DESKTOP : PHONE, async t => { await t.open(path); await t.settle(); t.nothing(name) })
}

for (const [what, path] of Object.entries(CODES)) for (const size of [PHONE, DESKTOP]) {
  const name = `${what} (${size.width} px) sends nothing`
  run(name, size, async t => { await t.open(path); await t.settle(); t.nothing(name); await t.shot(`${what.replaceAll(' ', '-')}-${size.width}`) })
}

run('invitation page in a hurry', PHONE, async t => {
  await t.open(CODES['invitation link']); await t.settle()
  await t.page.mouse.dblclick(200, 400); await t.settle()
  t.nothing('invitation page pressed twice sends nothing')
  await t.page.reload(); await t.settle()
  t.nothing('invitation page reloaded sends nothing')
  await t.context.setOffline(true); await t.page.waitForTimeout(500); await t.context.setOffline(false)
  await t.page.reload(); await t.settle()
  t.nothing('invitation page after the internet was gone sends nothing')
})

run('logo pressed on a page with a code', DESKTOP, async t => {
  await t.open(NOT_FOUND)
  await t.page.locator('a[href="/"]:has(img)').first().click()
  await t.page.waitForURL(APP + '/'); await t.settle()
  t.noCode('logo pressed on a page with a code: the next page does not name it')
  await t.page.goto(APP + '/about'); await t.page.waitForLoadState('load')
  check('logo pressed on a page with a code: later visitor pages are counted', await t.counted('/about'))
  t.noCode('logo pressed on a page with a code: later pages do not name it')
})

run('home button, back and forward', PHONE, async t => {
  await t.open(NOT_FOUND)
  await t.page.locator('main a[href="/"], a[href="/"]:not(:has(img))').first().click()
  await t.page.waitForURL(APP + '/'); await t.settle()
  await t.page.goBack(); await t.settle()
  await t.page.goForward(); await t.settle()
  t.noCode('home button on a page with a code, back and forward: the code is not sent')
})

run('from a visitor page to a staff page without a page load', DESKTOP, async t => {
  await t.open('/about')
  check('visitor page, then a staff page in the same tab: the visitor page is counted', await t.counted('/about'))
  await move(t.page, CODES['invitation link'])
  await t.page.waitForURL(/accept-invite/); await t.page.mouse.dblclick(300, 400); await t.settle()
  check('visitor page, then a staff page in the same tab: nothing from the staff page', t.views().every(v => v === '/about'), JSON.stringify(t.views()))
  await t.page.goBack(); await t.page.waitForURL(APP + '/about'); await t.settle()
  t.noCode('visitor page, staff page, back: the code is not sent')
})

run('invitation link typed after a visitor page', PHONE, async t => {
  await t.open('/history'); await t.counted('/history')
  await t.open(CODES['invitation link']); await t.settle()
  await t.page.goBack(); await t.settle()
  t.noCode('visitor page, invitation link typed, back button: the code is not sent')
})

for (const [from, path] of [['mistyped link', NOT_FOUND], ['sign-in page', CODES['sign-in with an invitation']]]) run(`${from}, then visitor pages without a page load`, PHONE, async t => {
  await t.open(path); await t.settle()
  await move(t.page, '/about'); await t.page.waitForURL(APP + '/about')
  check(`${from}, then a visitor page without a page load: it is counted`, await t.counted('/about'), JSON.stringify(t.views()))
  await move(t.page, '/history'); await t.page.waitForURL(APP + '/history')
  check(`${from}, then a second visitor page: it is counted`, await t.counted('/history'), JSON.stringify(t.views()))
  await t.page.goBack(); await t.page.goBack(); await t.settle()
  await t.page.goForward(); await t.settle()
  t.noCode(`${from}, visitor pages, back and forward: the code is not sent`)
})

run('between visitor pages', DESKTOP, async t => {
  await t.open('/about'); await t.counted('/about')
  await move(t.page, '/history')
  check('visitor page to visitor page without a page load is counted', await t.counted('/history'), JSON.stringify(t.views()))
})

run('Google answers slowly', PHONE, async t => {
  t.slowGoogle(3000)
  await t.open('/about'); await t.page.waitForTimeout(1000)
  await move(t.page, CODES['invitation link']); await t.page.waitForURL(/accept-invite/); await t.page.waitForTimeout(4000)
  await t.page.goBack(); await t.settle()
  t.noCode('Google answers when the invitation page is already open: the code is not sent')
})

run('new tab from the invitation page', DESKTOP, async t => {
  await t.open(CODES['invitation link'])
  const [tab] = await Promise.all([t.context.waitForEvent('page'), t.page.evaluate(() => { window.open('/about') })])
  await tab.waitForLoadState('load'); await t.settle()
  t.noCode('visitor page opened in a new tab from the invitation page: the code is not sent')
})

// a few at a time: each has its own browser window
await Promise.all(Array.from({ length: 5 }, async () => { while (cases.length) await start(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
