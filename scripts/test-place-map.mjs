// The travel map, the list and the place pages: distance, the road on the map, what to know before going, in three languages.
// Production build with NEXT_PUBLIC_SUPABASE_URL=http://localhost:54999 (not stub.localhost: the server reads the place pages, and Node cannot look that name up); this file answers as the database there. Map pictures are not loaded.
//   node scripts/test-place-map.mjs [http://localhost:3150] [shotsDir]     (tiles are loaded only when shotsDir is given)
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { PLACE_GUIDES, tripLine, mapsUrl } from '../content/place-guides.ts'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }

const place = (slug, title_en, title_lo, location_lat, location_lng, featured = false) => ({
  id: slug, slug, title_en, title_lo, title_th: null, excerpt_en: `Short text of ${title_en}.`, description_en: null, description_th: null, description_lo: null,
  region: 'Attapeu', district: 'sanxay', status: 'active', featured, image_urls: [], transport_price: null, location_lat, location_lng,
})
const PLACES = [
  place('nong-fa-lake', 'Nong Fa Lake', 'ໜອງຟ້າ', 15.1075, 107.424444), place('test-falls', 'Test Falls', null, 14.9, 106.9),
  place('tad-hua-khon', 'Tad Hua Khon Waterfall', 'ນ້ຳຕົກຕາດຫົວຄົນ', 15.2312525, 106.74633), place('wat-luang', 'Wat Luang', 'ວັດຫຼວງ', 14.8075, 106.8332),
  place('tad-sepa', 'Tad Sepa Waterfall', 'ນ້ຳຕົກຕາດເຊພະ', 14.7760651, 106.4424217),
  place('sae-pong-lai-waterfall', 'Sae Pong Lai Waterfall', null, 14.8039559, 106.4481955, true),
]

// ── the words and the roads, without a browser
const routes = JSON.parse(readFileSync(new URL('../public/place-routes.json', import.meta.url)))
const texts = g => [g.road, ...g.before, ...(g.more ?? [])]
check('every text is there in three languages', Object.values(PLACE_GUIDES).flatMap(texts).every(t => ['en', 'th', 'lo'].every(l => t[l]?.trim())))
check('every place has a road and every road a place', JSON.stringify(Object.keys(routes).sort()) === JSON.stringify(Object.keys(PLACE_GUIDES).sort()))
const sql = readFileSync(new URL('../supabase/migrations/140_attapeu_places.sql', import.meta.url), 'utf8')
check('every place of migration 140 has a guide', JSON.stringify([...sql.matchAll(/^ {2}\('([a-z0-9-]+)'/gm)].map(m => m[1]).concat('sae-pong-lai-waterfall').sort()) === JSON.stringify(Object.keys(PLACE_GUIDES).sort()))
const kmBetween = ([a, b], [c, d]) => 111.2 * Math.hypot(a - c, (b - d) * Math.cos(a * Math.PI / 180))
check('the drawn road is about as long as the distance we write', Object.entries(routes).every(([slug, r]) => {
  const drawn = r.slice(1).reduce((sum, p, i) => sum + kmBetween(p, r[i]), 1)
  return Math.abs(drawn - PLACE_GUIDES[slug].km) < Math.max(1.5, PLACE_GUIDES[slug].km * 0.06)
}))
// a visitor reads these before setting off: each warning by name, in the list "Before you go"
const warns = (slug, ...words) => words.every(w => PLACE_GUIDES[slug].before.some(t => w.test(t.en)))
const RAIN = /Do not (go|set off by road) in the rainy season \(May to October\)/, TELL = /tell someone where you are going/, FLOOD = /rise dramatically within hours.*further up the river/, BACK = /back at your vehicle by 3 pm/, BOMBS = /only on paths people use.*old bombs/
check('Sae Pong Lai: rains, rough road, the unconfirmed last part, tell someone', warns('sae-pong-lai-waterfall', RAIN, /only by motorbike or 4WD/, /local guide/, /last part, about 1\.5 km/, BACK, TELL, FLOOD, BOMBS))
check('Tad Sepa: rains, a local guide, tell someone', warns('tad-sepa', RAIN, /on foot.*not confirmed how far a motorbike can go/, /Ban Mai.*not confirmed/, /local guide/, BACK, TELL, FLOOD, BOMBS))
check('Nong Fa: dry season, guide, the night, permit, tell someone', warns('nong-fa-lake', /only in the dry season/, /local guide/, /spend the night/, /permit/, TELL, BOMBS))
check('Tad Hua Khon: rising water, tell someone', warns('tad-hua-khon', FLOOD, TELL, BOMBS))
check('the bomb warning says "only" in Thai and Lao too', Object.values(PLACE_GUIDES).flatMap(g => g.before).filter(t => /old bombs/.test(t.en)).every(t => t.th.includes('เฉพาะ') && t.lo.includes('ສະເພາະ')))
check('time and distance read well', tripLine('tad-hua-khon', 'en') === '55 km · 1 h 5 min' && tripLine('tad-sepa', 'th') === '58 กม. · 1 ชม. 30 นาที' && tripLine('nong-fa-lake', 'lo') === 'ປະມານ 165 ກມ' && tripLine('unknown', 'en') === null)
check('no directions where Google leads through Vietnam', mapsUrl('nong-fa-lake', 1, 2).includes('/search/') && mapsUrl('wat-luang', 1, 2).includes('/dir/') && mapsUrl('unknown', 1, 2).includes('/search/'))

const database = createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), slug = url.searchParams.get('slug')?.slice(3)
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' })
  res.end(JSON.stringify(req.method === 'GET' && url.pathname.endsWith('/destinations') ? PLACES.filter(p => !slug || p.slug === slug) : []))
})
await new Promise((ok, no) => database.on('error', no).listen(54999, ok))
const browser = await chromium.launch({ channel: 'chrome' })
async function open(path, { lang = 'en', width = 390, noRoads = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, serviceWorkers: 'block' }), page = await context.newPage()
  page.problems = []
  page.on('pageerror', e => page.problems.push(e.message))
  await context.addInitScript(l => localStorage.setItem('alan_lang', l), lang)
  if (!SHOTS) await page.route(/arcgisonline/, r => r.abort())
  if (noRoads === 'broken') await page.route(/place-routes/, r => r.fulfill({ status: 500, body: '' }))
  if (noRoads === 'silent') await page.route(/place-routes/, () => {}) // never answers
  await page.goto(APP + path)
  return page
}
const line = page => page.locator('#dest-map path[stroke="#1f5fa8"]')
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(1500); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: !name.startsWith('map') }) } } // a full-page picture resizes the window, which moves the map

// waits, because the map needs a moment to bring the pop-up in
const popupInside = (page, name) => page.waitForFunction(name => {
  const map = document.querySelector('#dest-map').getBoundingClientRect(), p = [...document.querySelectorAll('.dest-popup')].find(x => x.textContent.includes(name))?.getBoundingClientRect()
  return p && p.left >= map.left && p.top >= map.top && p.right <= map.right && p.bottom <= map.bottom
}, name, { timeout: 5000 }).then(() => true, () => false)

async function mapPage(width) {
  const page = await open('/map', { width })
  const rows = page.locator('main ul button')
  await page.locator('.leaflet-marker-icon').nth(5).waitFor()
  check(`${width}: the featured place first, then near to far`, (await rows.locator('span:first-child').allInnerTexts()).join() === 'Sae Pong Lai Waterfall,Wat Luang,Tad Hua Khon Waterfall,Tad Sepa Waterfall,Nong Fa Lake,Test Falls')
  check(`${width}: no road before a place is chosen`, await line(page).count() === 0)
  for (const [name, trip] of [['Tad Hua Khon Waterfall', '55 km · 1 h 5 min'], ['Nong Fa Lake', 'about 165 km']]) {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
    const open = page.locator('.dest-popup', { hasText: name }) // the one before it is still fading out
    await open.waitFor()
    await line(page).waitFor()
    await page.locator('main ul button[aria-pressed=true]').waitFor()
    check(`${width}: ${name}: distance in the pop-up, one road, row marked`, (await open.locator('.dest-popup-trip').innerText()) === trip && await line(page).count() === 1 && (await page.locator('main ul button[aria-pressed=true]').allInnerTexts()).join().startsWith(name))
    check(`${width}: ${name}: an unchecked road is dashed`, (await line(page).getAttribute('stroke-dasharray') !== null) === (name === 'Nong Fa Lake'))
    check(`${width}: ${name}: the whole pop-up is inside the map`, await popupInside(page, name))
    await shot(page, `map-${width}-${name.split(' ')[0]}`)
  }
  await page.getByRole('button', { name: /^Tad Sepa/ }).first().click()
  const sepa = page.locator('.dest-popup', { hasText: 'Tad Sepa' })
  await sepa.waitFor()
  check(`${width}: Tad Sepa: the pop-up says that you do not ride to the waterfall`, (await sepa.locator('.dest-popup-trip').innerText()) === '58 km · 1 h 30 min · last part on foot or by boat')
  await shot(page, `map-${width}-TadSepa`)
  // the known road ends before this place: the rest is dashed, up to the pin
  await page.getByRole('button', { name: /^Sae Pong Lai/ }).first().click()
  const pong = page.locator('.dest-popup', { hasText: 'Sae Pong Lai' })
  await pong.waitFor()
  check(`${width}: Sae Pong Lai: the pop-up says that the last part is not confirmed`, (await pong.locator('.dest-popup-trip').innerText()) === '63 km · 1 h 40 min · last part not confirmed')
  await line(page).first().waitFor()
  const dashes = await line(page).evaluateAll(all => all.map(p => p.getAttribute('stroke-dasharray') !== null))
  check(`${width}: Sae Pong Lai: the road, then a dashed line for the last part`, dashes.join() === 'false,true', dashes.join())
  await shot(page, `map-${width}-SaePongLai`)
  await page.getByRole('button', { name: /^Test Falls/ }).first().click()
  const last = page.locator('.dest-popup', { hasText: 'Test Falls' })
  await last.waitFor()
  check(`${width}: a place without a known road shows none`, await line(page).count() === 0 && await last.locator('.dest-popup-trip').count() === 0)
  // a pin on the map marks its row too, and closing the pop-up takes the road away
  await page.locator('.leaflet-marker-icon[title^="Wat Luang"]').evaluate(e => e.click())
  await page.locator('main ul button[aria-pressed=true]', { hasText: 'Wat Luang' }).waitFor()
  await line(page).waitFor()
  await page.locator('.dest-popup', { hasText: 'Wat Luang' }).locator('xpath=ancestor::*[contains(@class,"leaflet-popup ")]').locator('.leaflet-popup-close-button').evaluate(e => e.click())
  await line(page).waitFor({ state: 'detached' })
  check(`${width}: closing the pop-up clears the road and the row`, await page.locator('main ul button[aria-pressed=true]').count() === 0)
  // two quick choices: only the second opens
  for (const n of ['Nong Fa', 'Tad Hua Khon']) await page.getByRole('button', { name: new RegExp(`^${n}`) }).first().click()
  await page.locator('.dest-popup', { hasText: 'Tad Hua Khon' }).waitFor()
  check(`${width}: a quick second choice wins`, await page.locator('.dest-popup').count() === 1 && await line(page).count() === 1)
  // the next choice comes while the map is still bringing the pop-up before it in from the edge
  await page.evaluate(() => {
    const row = name => [...document.querySelectorAll('main ul button')].find(b => b.textContent.startsWith(name))
    window._destMap.once('autopanstart', () => setTimeout(() => row('Nong Fa').click(), 60))
    window._destMap.panBy([600, 0], { animate: false })
    document.querySelector('.leaflet-marker-icon[title^="Sae Pong"]').click()
  })
  check(`${width}: a choice during that move still ends inside the map`, await popupInside(page, 'Nong Fa'))
  check(`${width}: nothing sticks out sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  check(`${width}: no error on the page`, page.problems.length === 0, page.problems.join())
  await page.context().close()
}
const DANGEROUS = ['sae-pong-lai-waterfall', 'tad-sepa', 'nong-fa-lake', 'tad-hua-khon']
async function placePages(only) {
  for (const [lang, slug, words] of [
    ['en', 'tad-hua-khon', ['55 km · 1 h 5 min', 'Route 11', 'Before you go', 'by 3 pm', 'Lonely Planet']], ['th', 'nong-fa-lake', ['ประมาณ 165 กม.', 'เวียดนาม', 'คนนำทาง']],
    ['lo', 'tad-hua-khon', ['55 ກມ · 1 ຊົ່ວໂມງ 5 ນາທີ', 'ທາງເລກ 11', 'ຍັງບໍ່ທັນມີຄົນລາວກວດ']], ['en', 'sae-pong-lai-waterfall', ['63 km · 1 h 40 min', 'walk through the forest', 'Sanamxay', 'rainy season']],
    ...['en', 'th', 'lo'].flatMap(l => DANGEROUS.map(slug => [l, slug, PLACE_GUIDES[slug].before.map(t => t[l])])),
  ].filter(([lang]) => lang === only)) {
    const page = await open(`/destinations/${slug}`, { lang })
    await page.getByText(words[0]).first().waitFor()
    const text = await page.locator('main').innerText()
    check(`${lang} ${slug}: says what to know`, words.every(w => text.includes(w)), words.filter(w => !text.includes(w)).join())
    const href = await page.locator('main a[href*="google.com/maps"]').getAttribute('href')
    check(`${lang} ${slug}: the map button`, href.includes(slug === 'nong-fa-lake' ? '/search/' : '/dir/'), href)
    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: 900 })
      check(`${width}: ${lang} ${slug}: nothing sticks out sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await shot(page, `place-${width}-${lang}-${slug}`)
    }
    await page.context().close()
  }
}
async function plainPlace() {
  const page = await open('/destinations/test-falls')
  check('a place without a guide still opens, without empty headings', (await page.locator('h1').innerText()) === 'Test Falls' && await page.locator('main h2').count() === 0)
  await page.context().close()
}
async function listAndFailure() {
  const list = await open('/destinations')
  await list.getByText('165 km').waitFor()
  check('the list shows distances', await list.locator('main li', { hasText: 'Wat Luang' }).getByText('3.5 km · 7 min').count() === 1)
  await shot(list, 'list-390')
  await list.context().close()
  for (const noRoads of ['broken', 'silent']) {
    const page = await open('/map', { noRoads })
    await page.getByRole('button', { name: /^Wat Luang/ }).first().click()
    await page.locator('.dest-popup', { hasText: 'Wat Luang' }).waitFor()
    check(`road file ${noRoads}: the map still works`, page.problems.length === 0 && await line(page).count() === 0)
    await page.context().close()
  }
}
try { await Promise.all([mapPage(390), mapPage(1366), placePages('en'), placePages('th'), placePages('lo'), plainPlace(), listAndFailure()]) } finally { await browser.close(); database.close(); database.closeAllConnections() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exitCode = bad ? 1 : 0
