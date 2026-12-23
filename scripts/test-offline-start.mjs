// The service worker (public/sw.js) with the internet gone: /pos opens after ONE online visit, however it was reached,
// and a page that was never opened shows "no internet, try again" instead of a blank screen.
// Shop data is made up (pos-look-stub.mjs). Being offline is real: the pages come through a small relay that is shut down.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3150
//   node scripts/test-offline-start.mjs [http://localhost:3150] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { launch, openPos } from './pos-look-stub.mjs'
const TARGET = new URL(process.argv[2] ?? 'http://localhost:3150'), SHOTS = process.argv[3], APP = 'http://shop.localhost:3159'
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

let relay = null
let hold = false, lose = null // hold: connected but nothing answers; lose: paths that break off
const online = () => new Promise(done => {
  relay = createServer((q, r) => {
    if (hold) return
    if (lose?.test(q.url)) return void r.destroy()
    const up = request({ host: TARGET.hostname, port: TARGET.port, path: q.url, method: q.method, headers: q.headers }, a => { r.writeHead(a.statusCode, a.headers); a.pipe(r) })
    up.on('error', () => r.destroy()); q.pipe(up)
  }).listen(3159, done)
})
const offline = () => new Promise(done => { relay.close(done); relay.closeAllConnections() })

const browser = await launch()
const PC = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 }
const text = p => p.evaluate(() => document.body.innerText.trim())
const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` })
// the worker controls the page and has nothing left to store
const settled = async p => {
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 })
  let last = -1
  for (let i = 0; i < 20; i++) {
    const n = await p.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n })
    if (n === last) return
    last = n; await p.waitForTimeout(1000)
  }
}
const open = o => openPos(browser, APP, { look: 'new', serviceWorkers: 'allow', ...o })
async function opensOffline(name, x, product) {
  await offline(); x.state.down = true
  // a font first needed offline falls back to the system's; those the visit used must be there
  const used = await x.page.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname).filter(p => p.startsWith('/fonts/')))
  const lost = [], noFont = []; x.page.on('requestfailed', q => { const f = new URL(q.url()).pathname; if (used.includes(f)) noFont.push(f) }); x.page.on('requestfailed', q => q.url().includes('/_next/static/') && lost.push(new URL(q.url()).pathname))
  await x.page.goto(`${APP}/pos`).catch(() => {})
  check(`${name}: the menu is on the screen offline`, await x.page.getByText(product).first().waitFor({ timeout: 18000 }).then(() => true, () => false), JSON.stringify((await text(x.page)).slice(0, 120)))
  check(`${name}: no script or style is missing offline`, !lost.length, lost.join(' '))
  check(`${name}: the ${used.length} fonts of the online visit are there offline`, used.length > 0 && !noFont.length, noFont.join(' '))
  await shot(x.page, name.replace(/\W+/g, '-'))
}

for (const [name, run] of Object.entries({
  first: async () => {
    const x = await open({ size: PC }); await settled(x.page)
    await opensOffline('first visit straight to /pos', x, 'ครัวซองต์')
    await x.context.close()
  },
  phone: async () => {
    const x = await open({ size: PHONE, lang: 'lo' }); await settled(x.page)
    await opensOffline('first visit on a phone, Lao', x, 'ຄົວຊອງ')
    await x.context.close()
  },
  login: async () => {
    // a signed-in cashier who opens /login is moved on to /pos inside the app: the browser never asks for /pos itself
    const x = await open({ size: PC, role: 'cashier' }), p = await x.context.newPage()
    await p.goto(`${APP}/login`); await p.waitForURL('**/pos', { timeout: 20000 }); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    const direct = await p.evaluate(() => performance.getEntriesByType('navigation')[0].name)
    check('reached from /login: the browser itself asked only for /login', direct.endsWith('/login'), direct)
    await settled(p); await opensOffline('reached from /login', { ...x, page: p }, 'ครัวซองต์')
    await x.context.close()
  },
  expired: async () => {
    // the sign-in lasts an hour: the till opened the next morning with no internet holds an expired one
    const x = await open({ size: PC }), p = x.page; await settled(p)
    const expire = () => p.evaluate(() => { const s = JSON.parse(localStorage.getItem('alan_pos_session')); s.expires_at = Math.floor(Date.now() / 1000) - 3600; localStorage.setItem('alan_pos_session', JSON.stringify(s)) })
    let answer = 'abort'
    await x.context.route('**/auth/v1/token**', r => answer === 'abort' ? r.abort() : answer === 'hang' ? undefined : r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}' }))
    for (const how of ['abort', 'hang']) {
      answer = how; await expire()
      if (relay.listening) await opensOffline(`expired sign-in, ${how}`, x, 'ครัวซองต์')
      else { await p.goto(`${APP}/pos`); check(`expired sign-in, ${how}: the menu is on the screen offline`, await p.getByText('ครัวซองต์').first().waitFor({ timeout: 18000 }).then(() => true, () => false)) }
    }
    // every renewal attempt has given up by now: the till must still be open
    answer = 'abort'; await p.goto(`${APP}/pos`); await p.waitForTimeout(40000)
    check('expired sign-in: still on the till after every renewal attempt failed', new URL(p.url()).pathname === '/pos' && (await text(p)).includes('ครัวซองต์'), p.url())
    await online(); x.state.down = false; answer = 'refuse'; await p.goto(`${APP}/pos`)
    check('expired sign-in the server refuses: sent to sign in', await p.waitForURL('**/login?next=%2Fpos', { timeout: 20000 }).then(() => true, () => false), p.url())
    await x.context.close()
  },
  deploy: async () => {
    // the connection is lost after the new page arrived but before its files: the old copy must survive
    const x = await open({ size: PC }), p = x.page; await settled(p)
    const kept = () => p.evaluate(async () => { for (const k of await caches.keys()) { const r = await (await caches.open(k)).match('/pos'); if (r) return r.text() } return null })
    const before = await kept()
    await p.evaluate(async () => { for (const k of await caches.keys()) { const c = await caches.open(k); for (const q of await c.keys()) if (q.url.includes('/chunks/app/pos/')) await c.delete(q) } })
    await p.evaluate(async html => { for (const k of await caches.keys()) { const c = await caches.open(k); if (await c.match('/pos')) await c.put('/pos', new Response(html + '<!--old copy-->', { headers: { 'content-type': 'text/html' } })) } }, before)
    lose = /chunks\/app\/pos\//; await p.goto(`${APP}/pos`).catch(() => {}); await p.waitForTimeout(3000)
    check('files of a new page never arrived: the old copy is still kept', (await kept())?.endsWith('<!--old copy-->'))
    lose = null; await p.goto(`${APP}/pos`); await settled(p)
    check('files arrive: the new page is kept', (await kept()) === before)
    await x.context.close()
  },
  hang: async () => {
    const x = await open({ size: PHONE }), p = x.page; await settled(p)
    hold = true; const t = Date.now(); await p.goto(`${APP}/map`, { timeout: 40000 }).catch(() => {}); hold = false
    check('connected but nothing answers: "no internet" within 25 s', (await text(p)).includes('ไม่มีอินเทอร์เน็ต') && Date.now() - t < 25000, `${Date.now() - t} ms`)
    await x.context.close()
  },
  unknown: async () => {
    for (const [lang, words] of Object.entries({ th: 'ไม่มีอินเทอร์เน็ต', lo: 'ບໍ່ມີອິນເຕີເນັດ', en: 'No internet' })) {
      const x = await open({ size: PHONE, lang }), p = x.page; await settled(p)
      await offline(); await p.goto(`${APP}/map`).catch(() => {})
      const seen = await text(p)
      check(`never opened, offline, ${lang}: says so in that language only`, seen.includes(words) && ['ไม่มีอินเทอร์เน็ต', 'ບໍ່ມີອິນເຕີເນັດ', 'No internet'].filter(w => seen.includes(w)).length === 1, JSON.stringify(seen))
      await shot(p, `no-internet-${lang}`)
      const retry = p.getByRole('button').filter({ visible: true })
      if (!await retry.count()) { check(`never opened, offline, ${lang}: retry button`, false); await online(); await x.context.close(); continue }
      check(`never opened, offline, ${lang}: retry button is big enough to tap`, (await retry.boundingBox()).height >= 44)
      await retry.click(); await p.waitForTimeout(800)
      check(`${lang}: still offline, retry shows the same page`, (await text(p)).includes(words))
      await online(); await p.getByRole('button').filter({ visible: true }).click()
      check(`${lang}: back online, retry opens the page`, await p.locator('.leaflet-container').first().waitFor({ timeout: 20000 }).then(() => true, () => false))
      check(`${lang}: the no-internet page is not kept as the page`, await p.evaluate(async w => { for (const k of await caches.keys()) for (const r of await (await caches.open(k)).matchAll()) if ((r.headers.get('content-type') ?? '').includes('html') && (await r.text()).includes(w)) return false; return true }, words))
      await x.context.close()
    }
  },
})) {
  if (!relay?.listening) await online()
  await run().catch(e => check(`${name} crashed`, false, String(e).slice(0, 300)))
}
await browser.close(); if (relay.listening) await offline()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
