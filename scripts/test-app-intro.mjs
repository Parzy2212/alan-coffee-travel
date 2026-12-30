// The installed app opens with a small story (valley, sunrise, cat): once per start, over the page and gone by itself. A browser tab
// plays it once a day. People who asked for no movement never see it. The A icons are gone.
//   node scripts/test-app-intro.mjs [http://localhost:3150] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
async function visit(path, { app = true, still = false, phone = true } = {}) {
  const y = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }, serviceWorkers: 'block', reducedMotion: still ? 'reduce' : 'no-preference' }), p = await y.newPage()
  const errors = []; p.on('console', m => { if (m.type() === 'error' && /hydrat|did not match/i.test(m.text())) errors.push(m.text()) }); p.on('pageerror', e => errors.push(String(e)))
  await p.route('**/*', r => r.request().url().startsWith(APP) && r.request().method() === 'GET' ? r.continue() : r.abort())
  await p.addInitScript(app => {
    window.__seen = 0
    document.addEventListener('animationstart', e => { if (e.target.id === 'app-intro') window.__seen++ }, true)
    if (!app) return
    const real = window.matchMedia.bind(window)
    window.matchMedia = q => /standalone/.test(q) ? { ...real('all'), matches: true } : real(q)
  }, app)
  await p.goto(APP + path, { waitUntil: 'commit' })
  return { y, p, errors, intro: p.locator('#app-intro') }
}
for (const path of ['/login', '/']) {
  const { y, p, intro, errors } = await visit(path)
  await intro.waitFor(); check(`${path}: plays when the app starts`, true)
  check(`${path}: covers the whole screen`, await p.evaluate(() => { const r = document.getElementById('app-intro').getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight }))
  await intro.waitFor({ state: 'hidden', timeout: 10000 })
  // read from the animation itself: a busy computer shows it later, not longer
  await p.waitForLoadState('load')
  check(`${path}: page can be used afterwards`, await p.evaluate(() => !document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('#app-intro')))
  await p.reload(); await p.waitForLoadState('load')
  check(`${path}: not again on a reload`, await p.evaluate(() => !document.documentElement.hasAttribute('data-app-start')) && await intro.isHidden())
  const next = await y.newPage(); await next.addInitScript(() => { const real = window.matchMedia.bind(window); window.matchMedia = q => /standalone/.test(q) ? { ...real('all'), matches: true } : real(q) }); await next.goto(APP + path, { waitUntil: 'commit' })
  check(`${path}: plays again on the next start of the app`, await next.locator('#app-intro').waitFor({ timeout: 10000 }).then(() => true, () => false)); await next.close()
  check(`${path}: no page errors`, !errors.length, errors.join(' | ').slice(0, 300)); await y.close()
}
{
  const { y, intro } = await visit('/login'); await intro.waitFor()
  const s = await intro.evaluate(el => { const t = el.getAnimations()[0].effect.getComputedTiming(); return t.endTime })
  check('two and a half seconds at most', s <= 2500, `${s} ms`)
  await intro.click(); check('a tap ends it', await intro.isHidden()); await y.close()
}
{
  // React swallows a tap that comes while the page is loading: half of the tries failed before the opening listened first
  let ended = 0
  for (let i = 0; i < 8; i++) { const { y, intro } = await visit('/', { app: false }); await intro.waitFor(); await intro.click(); if (await intro.isHidden()) ended++; await y.close() }
  check('a tap while the page is loading ends it, 8 of 8', ended === 8, `${ended} of 8`)
}
{
  const { y, p, intro } = await visit('/login'); await p.waitForLoadState('load')
  await p.evaluate(() => { document.documentElement.setAttribute('data-app-start', ''); const b = document.createElement('button'); b.onclick = () => { window.__pressed = (window.__pressed ?? 0) + 1 }; document.body.append(b); b.focus() })
  await p.keyboard.press('Enter')
  check('a key ends it and does not press the hidden button', await intro.isHidden() && await p.evaluate(() => !window.__pressed))
  await p.keyboard.press('Enter'); check('the next key works as always', await p.evaluate(() => window.__pressed === 1)); await y.close()
}
{
  const { y, p } = await visit('/login', { app: false }); await p.waitForLoadState('load')
  const button = p.getByRole('button', { name: /ติดตั้ง|install|ຕິດຕັ້ງ/i }); await button.first().waitFor()
  await p.addInitScript(() => { window.PosPrinterApp = {} }); await p.reload(); await p.waitForLoadState('networkidle')
  check('no install button inside the Android printer app', await button.count() === 0); await y.close()
}
for (const path of ['/', '/login']) {
  const { y, intro } = await visit(path, { app: false }); await intro.waitFor(); check(`${path} browser tab: plays`, true)
  await intro.click(); check(`${path} browser tab: a tap ends it`, await intro.isHidden())
  const again = async name => { const p = await y.newPage(); await p.goto(APP + path); check(`${path} ${name}`, await p.locator('#app-intro').isHidden() !== name.includes('plays')); await p.close() }
  await again('new tab the same day: silent')
  await y.addInitScript(() => localStorage.setItem('alan_intro', 'yesterday')); await again('the next day: plays'); await y.close()
}
for (const [name, o] of [['no movement asked', { still: true }], ['browser tab, no movement asked', { app: false, still: true }]]) for (const path of ['/', '/login']) {
  const { y, p, intro } = await visit(path, o); await p.waitForLoadState('load')
  check(`${path} ${name}: does not play`, await intro.isHidden() && await p.evaluate(() => window.__seen === 0)); await y.close()
}
if (SHOTS) for (const phone of [true, false]) {
  const { y, p, intro } = await visit('/login', { phone }); await intro.waitFor()
  for (const ms of [250, 600, 900, 1200, 1600, 2100]) {
    await p.evaluate(t => { for (const a of document.getAnimations()) if (a.effect.target.closest('#app-intro')) { a.pause(); a.currentTime = t } }, ms)
    await p.screenshot({ path: `${SHOTS}/intro-${phone ? 'phone' : 'pc'}-${String(ms).padStart(4, '0')}.png` })
  }
  await y.close()
}
{
  const get = async u => { const r = await fetch(APP + u); return { ok: r.ok, type: r.headers.get('content-type') ?? '', body: Buffer.from(await r.arrayBuffer()) } }
  for (const file of ['/manifest.json', '/travel.webmanifest']) for (const { src, sizes } of JSON.parse((await get(file)).body).icons) { const { ok, body } = await get(src); check(`icon ${src} is ${sizes}`, ok && `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}` === sizes) }
  const ico = (await get('/favicon.ico?v=3')).body
  check('tab icon holds 16, 32, 48 and 96', ico.readUInt16LE(4) === 4 && [0, 1, 2, 3].map(i => ico[6 + 16 * i]).join() === '16,32,48,96')
  for (const path of ['/', '/login']) check(`${path}: asks for the new tab icon`, (await get(path)).body.toString().includes('/favicon.ico?v=3'))
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
