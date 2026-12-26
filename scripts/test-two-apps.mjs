// The visitor site and the POS on one address: each has its own installable app, visitors are offered no way into the
// POS, the POS is not listed by search engines, and the sign-in pages do not lead out to the visitor site.
// Shop data is made up (pos-look-stub.mjs).
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3195
//   node scripts/test-two-apps.mjs [http://localhost:3195] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
import { openContext } from './local-copy-browser.mjs'

const APP = process.argv[2] ?? 'http://localhost:3195', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const get = async path => {
  const r = await fetch(APP + path, { redirect: 'manual', headers: { accept: 'text/html' } })
  return { status: r.status, body: await r.text() }
}
const manifests = html => [...html.matchAll(/<link rel="manifest" href="([^"]*)"/g)].map(m => m[1]).join()
const POS_LINK = /href="\/(login|signup|pos|pos-product|cafe|shop|staff|queue|owner|account|dashboard|admin)[/"?]/

for (const path of ['/', '/destinations', '/history', '/food', '/map', '/about', '/contact', '/experiences', '/no-such-page']) {
  const { body } = await get(path)
  check(`visitor ${path}: the travel app`, manifests(body) === '/travel.webmanifest' && body.includes('content="Alan Travel"'), manifests(body))
  check(`visitor ${path}: no link to the POS or back office`, !POS_LINK.test(body), body.match(POS_LINK)?.[0])
}
for (const path of ['/login', '/signup', '/forgot-password', '/accept-invite', '/onboarding', '/account/profile', '/account/reset-password', '/pos', '/pos-product', '/pos-product/pricing', '/cafe', '/cafe/import', '/shop/settings', '/staff', '/queue', '/owner', '/dashboard']) {
  const { status, body } = await get(path)
  check(`POS ${path}: served at the same address`, status === 200, String(status))
  check(`POS ${path}: the POS app`, manifests(body) === '/manifest.json' && body.includes('content="Alan Cafe OS"'), manifests(body))
  check(`POS ${path}: not listed by search engines`, /<meta name="robots" content="noindex/.test(body))
}
for (const [path, start] of [['/travel.webmanifest', '/'], ['/manifest.json', '/pos']]) {
  const r = await get(path)
  const m = r.status === 200 ? JSON.parse(r.body) : {}
  check(`${path}: opens ${start}`, m.start_url === start, `${r.status} ${m.start_url}`)
  for (const icon of m.icons ?? []) check(`${path}: ${icon.src} is there`, (await get(icon.src)).status === 200)
}

const browser = await launch()
for (const [w, size] of [['390', { width: 390, height: 844 }], ['1366', { width: 1366, height: 768 }]]) {
  const { context, page } = await openContext(browser, { size })
  const shot = name => SHOTS && page.screenshot({ path: `${SHOTS}/${name}-${w}.png` })
  for (const path of ['/login', '/forgot-password', '/signup', '/accept-invite']) {
    await page.goto(APP + path)
    await page.locator('main a, main button').first().waitFor({ timeout: 20000 })
    check(`${w} ${path}: no link out to the visitor site`, !await page.locator('a[href="/"]').count())
    if (path === '/login') await shot('pos-login')
  }
  await page.goto(`${APP}/`)
  await page.locator('footer').waitFor({ timeout: 20000 })
  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].filter(a => a.origin === location.origin).map(a => a.pathname))
  const pos = links.filter(p => /^\/(login|pos|pos-product|cafe|shop|staff|queue|owner|admin)($|\/)/.test(p))
  check(`${w} travel home: no link to the POS`, !pos.length, pos.join(' '))
  await shot('travel-home')
  await page.locator('footer').scrollIntoViewIfNeeded()
  await shot('travel-footer')
  await context.close()

  const x = await openPos(browser, APP, { look: 'new', size })
  check(`${w} the POS still runs at /pos`, new URL(x.page.url()).pathname === '/pos' && await x.page.getByText('ครัวซองต์').first().isVisible(), x.page.url())
  if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/pos-selling-${w}.png` })
  await x.context.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
