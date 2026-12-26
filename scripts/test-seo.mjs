// What Google and link previews read, on a production build: which pages may be listed, each page's own address, title and
// picture, true structured data, real 404s. No live database: this file answers as the database on port 54997.
//   NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54997 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub npx next build
//   npx next start -p 3170     then     node scripts/test-seo.mjs 3170
// node_modules must be a real folder: when it is a link to another worktree, every page rendered per request answers 500.
// Windows does not look up *.localhost for Node: there, use http://localhost:54997 instead.
import { createServer } from 'node:http'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'

const BASE = `http://localhost:${process.argv[2] ?? process.env.PORT ?? 3170}`, SITE = 'https://alancoffeetravel.com'
const LISTED = ['/', '/destinations', '/history', '/food', '/map', '/about', '/contact', '/experiences', '/destinations/test-falls']
const PRIVATE = ['/pos-product', '/pos-product/pricing', '/login', '/forgot-password', '/accept-invite', '/onboarding', '/signup', '/account/profile', '/account/activity', '/admin/login', '/dashboard', '/pos', '/cafe', '/cafe/import', '/owner', '/queue', '/staff', '/staff/verify/x', '/shop/billing', '/shop/settings', '/shop/team']
const PLACE = { id: 'p1', slug: 'test-falls', title_en: 'Test Falls', excerpt_en: 'A test place.', region: 'Attapeu', status: 'active', image_urls: ['https://example.com/tall.jpg'] }
const TRIP = { id: 'e1', slug: 'test-trip', title_en: 'Test Trip', status: 'active', guides: { id: 'g1', name: 'Hidden Name', slug: 'hidden-slug' } }

let down = false
const database = createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), slug = url.searchParams.get('slug')
  const rows = url.pathname.endsWith('/destinations') && (!slug || slug === `eq.${PLACE.slug}`) ? [PLACE] : slug === `eq.${TRIP.slug}` ? [TRIP] : url.pathname.endsWith('/site_settings') ? [{ key: 'airbnb_url', value: 'https://www.airbnb.com/rooms/123' }] : []
  const headers = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  if (down) return res.writeHead(400, headers).end('{"message":"down","code":"XX000"}')
  res.writeHead(200, headers).end(JSON.stringify(rows))
})
before(() => new Promise((ok, no) => database.on('error', no).listen(54997, ok)))
after(() => new Promise(ok => { database.close(ok); database.closeAllConnections() }))

const decode = s => s?.replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('&quot;', '"')
async function read(path) {
  // a preview robot gets the tags in <head>; browsers may get them later in the stream
  const res = await fetch(BASE + path, { redirect: 'manual', headers: { 'user-agent': 'facebookexternalhit/1.1' } })
  const html = await res.text()
  const all = rx => [...html.matchAll(rx)].map(m => decode(m[1]))
  const meta = name => all(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, 'g'))
  return { status: res.status, html, meta, titles: all(/<title>([^<]*)<\/title>/g), canonical: all(/<link rel="canonical" href="([^"]*)"/g), ld: [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => JSON.parse(m[1])) }
}

for (const path of LISTED) test(`listed ${path}`, async () => {
  const p = await read(path), url = SITE + (path === '/' ? '' : path)
  assert.equal(p.status, 200)
  assert.ok(!p.meta('robots').join().includes('noindex'), 'may be listed')
  assert.deepEqual(p.canonical, [url])
  assert.equal(p.titles.length, 1)
  if (path !== '/destinations/test-falls' && path !== '/about') assert.deepEqual(p.meta('og:title'), p.titles, 'preview title is the page title')
  assert.deepEqual(p.meta('twitter:title'), p.meta('og:title'))
  assert.deepEqual(p.meta('og:url'), [url])
  assert.equal(p.meta('og:image').length, 1, 'preview picture')
  assert.deepEqual(p.meta('og:site_name'), ['Alan Coffee & Travel'])
  assert.ok(!/hreflang=/i.test(p.html), 'no hreflang while the languages share one address')
  assert.equal([...p.html.matchAll(/<h1[ >]/g)].length, 1, 'one h1')
  assert.ok([...p.html.matchAll(/<img[^>]*>/g)].every(m => / alt=/.test(m[0])), 'every picture has alt')
  // only lodging is open: no café, hours, prices, ratings or tours
  assert.ok(!/CafeOrCoffeeShop|Restaurant|openingHours|priceRange|aggregateRating|"offers"|TouristTrip|TravelAgency|SearchAction/.test(JSON.stringify(p.ld)), 'structured data claims only what is open')
})

for (const path of PRIVATE) test(`not listed ${path}`, async () => {
  const p = await read(path)
  assert.equal(p.status, 200)
  assert.deepEqual(p.meta('robots'), ['noindex, nofollow'])
  assert.deepEqual(p.meta('googlebot'), [])
})

test('guides are hidden: old links go home, for now only, and no page or the sitemap names them', async () => {
  for (const path of ['/guides', '/guides/alan', '/become-a-guide']) {
    const res = await fetch(BASE + path, { redirect: 'manual' })
    assert.deepEqual([res.status, new URL(res.headers.get('location'), BASE).pathname], [307, '/'], path)
  }
  for (const path of LISTED) assert.ok(!/href="[^"]*(\/guides|become-a-guide|#guide)/.test((await read(path)).html), path)
  assert.ok(!/guide/.test(await (await fetch(`${BASE}/sitemap.xml`)).text()))
  const trip = await read('/experiences/test-trip')
  assert.equal(trip.status, 200)
  assert.ok(!/Hidden Name|hidden-slug/.test(trip.html), 'the name of a trip\'s guide is in the page source')
})

test('rooms are hidden: no page names them, its source included', async () => {
  for (const path of LISTED) assert.ok(!/airbnb\.com|LodgingBusiness|ห้องพัก/i.test((await read(path)).html), path)
})

test('unknown addresses are real 404s', async () => {
  for (const path of ['/nope', '/destinations/nope', '/experiences/nope']) {
    const p = await read(path)
    assert.equal(p.status, 404, path)
    assert.ok(p.meta('robots').includes('noindex'), path)
    assert.ok(!p.meta('robots').some(r => /(^|, )index/.test(r)), `${path} does not also say index`)
    assert.deepEqual(p.canonical, [], path)
    assert.deepEqual([...new Set(p.titles)], ['404 — Page Not Found | Alan Coffee & Travel'], path)
  }
})

test('a place says its own facts, and a picture of unknown size claims no size', async () => {
  const p = await read('/destinations/test-falls')
  assert.deepEqual(p.meta('og:image'), PLACE.image_urls)
  assert.deepEqual(p.meta('og:image:width'), [])
  assert.equal(p.ld.find(d => d['@type'] === 'TouristAttraction')?.name, PLACE.title_en)
})

test('a database outage is an error, not "this place does not exist"', async () => {
  down = true
  try { assert.equal((await read('/destinations/test-falls')).status, 500) } finally { down = false }
})

test('sitemap and robots', async () => {
  const urls = [...(await (await fetch(`${BASE}/sitemap.xml`)).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1])
  assert.ok(urls.includes(SITE) && ['/destinations', '/history', '/food'].every(p => urls.includes(SITE + p)))
  assert.ok(urls.every(u => !PRIVATE.some(p => u === SITE + p)))
  const robots = await (await fetch(`${BASE}/robots.txt`)).text()
  assert.ok(robots.includes(`Sitemap: ${SITE}/sitemap.xml`))
  assert.ok(!/^Disallow: \/./m.test(robots), 'a blocked page cannot show its noindex')
})
