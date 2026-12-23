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
const online = () => new Promise(done => {
  relay = createServer((q, r) => {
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
  const lost = []; x.page.on('requestfailed', q => q.url().includes('/_next/static/') && lost.push(new URL(q.url()).pathname))
  await x.page.goto(`${APP}/pos`).catch(() => {})
  check(`${name}: the menu is on the screen offline`, await x.page.getByText(product).first().waitFor({ timeout: 15000 }).then(() => true, () => false), JSON.stringify((await text(x.page)).slice(0, 120)))
  check(`${name}: no script or style is missing offline`, !lost.length, lost.join(' '))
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
