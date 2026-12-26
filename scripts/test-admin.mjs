// The whole /admin page on a phone and a PC, against a LOCAL database copy with invented data. Never the real project.
//   COPY_API=http://localhost:3212 COPY_JWT_SECRET=… node scripts/test-admin.mjs [http://localhost:3150] [shotsDir]
// The app must be built and started with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999, NEXT_PUBLIC_SUPABASE_ANON_KEY=stub,
// (another test running on this computer? build with a different port and set STUB_PORT to it)
// SUPABASE_SERVICE_ROLE_KEY=local, ADMIN_PASSWORD=local-test, any ADMIN_SESSION_SECRET. This script answers that address itself: /rest/v1 from the copy
// with the role the key stands for, /storage/v1 with a small fake. The tables it uses are emptied first.
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { jwt, launch } from './local-copy-browser.mjs'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], API = process.env.COPY_API ?? 'http://localhost:3212', STUB_PORT = Number(process.env.STUB_PORT ?? 54999)
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

// ── invented pictures ───────────────────────────────────────
function png(w, h, colour) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(8 + b.length); o.writeUInt32BE(data.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 4 + b.length); return o }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2
  const px = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) colour(x / w, y / h).forEach((c, i) => { px[y * (w * 3 + 1) + 1 + x * 3 + i] = c })
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(px)), part('IEND', Buffer.alloc(0))])
}
const hills = (sky, land) => png(320, 200, (x, y) => y > .5 + .12 * Math.sin(x * 9) ? land : sky)
const PICTURES = [hills([95, 127, 140], [46, 74, 54]), hills([201, 168, 120], [75, 90, 44]), hills([138, 167, 181], [47, 77, 60])]

// a 3000x2000 jpg marked "turn right" (orientation 6) with a GPS part
const PLACE = Buffer.from([0, 0, 0, 14, 0, 0, 0, 1, 0, 0, 0, 48, 0, 0, 0, 1, 0, 0, 3, 231, 0, 0, 0, 100])
async function phonePhoto(page) {
  const jpg = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); x.fillStyle = '#4a6'; x.fillRect(0, 0, 3000, 2000); return c.toDataURL('image/jpeg').split(',')[1] }), 'base64')
  const n = (v, bytes) => { const b = Buffer.alloc(bytes); b.writeUIntBE(v, 0, bytes); return b }, tag = (id, type, count, value) => Buffer.concat([n(id, 2), n(type, 2), n(count, 4), value])
  const tiff = Buffer.concat([Buffer.from('MM'), n(42, 2), n(8, 4), n(2, 2), tag(0x112, 3, 1, Buffer.concat([n(6, 2), n(0, 2)])), tag(0x8825, 4, 1, n(38, 4)), n(0, 4),
    n(2, 2), tag(1, 2, 2, Buffer.from('N\0\0\0')), tag(2, 5, 3, n(68, 4)), n(0, 4), PLACE])
  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff])
  return Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xff, 0xe1]), n(body.length + 2, 2), body, jpg.subarray(2)])
}
// the uploaded body is a form with the picture in it
const sizeOf = (page, form) => page.evaluate(async b64 => { const all = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), at = all.findIndex((v, i) => v === 255 && all[i + 1] === 216 && all[i + 2] === 255); const m = await createImageBitmap(new Blob([all.slice(at)], { type: 'image/jpeg' })); return `${m.width}x${m.height}` }, form.toString('base64'))

// ── the stand-in for Supabase ───────────────────────────────
const uploads = [], sent = [], stub = { fail: null, slow: null, lose: null } // slow(path) -> ms to wait; lose(method, path): saved, but the answer never arrives; fail(method, path) -> true: this request answers 500
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), chunks = []; for await (const c of req) chunks.push(c)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const json = (b, s = 200) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.method === 'OPTIONS') return json({})
  if (stub.slow) await new Promise(ok => setTimeout(ok, stub.slow(u.pathname)))
  if (stub.fail?.(req.method, u.pathname)) return json({ message: 'fake outage' }, 500)
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) {
    const path = u.pathname.slice('/storage/v1/object/upload/sign/'.length)
    if (req.method === 'POST') return req.headers.apikey === 'local' ? json({ url: `/object/upload/sign/${path}?token=signed` }) : json({ message: 'denied' }, 403)
    if (u.searchParams.get('token') !== 'signed') return json({ message: 'denied' }, 403)
    uploads.push(path); sent.push(Buffer.concat(chunks)); return json({ Key: path })
  }
  if (u.pathname.startsWith('/storage/v1/object/public/')) { res.writeHead(200, { ...cors, 'content-type': 'image/png' }); return res.end(PICTURES[Number(u.pathname.match(/pic(\d)/)?.[1] ?? 0)]) }
  if (!u.pathname.startsWith('/rest/v1/')) return json([])
  const h = { authorization: `Bearer ${jwt({ role: req.headers.apikey === 'local' ? 'service_role' : 'anon' })}` }
  for (const k of ['accept', 'content-type', 'prefer', 'range']) if (req.headers[k]) h[k] = req.headers[k]
  const r = await fetch(API + u.pathname.slice(8) + u.search, { method: req.method, headers: h, body: chunks.length ? Buffer.concat(chunks) : undefined })
  if (stub.lose?.(req.method, u.pathname)) return json({ message: 'answer lost' }, 502)
  res.writeHead(r.status, { ...cors, 'content-type': r.headers.get('content-type') ?? 'application/json' }); res.end(Buffer.from(await r.arrayBuffer()))
})
await new Promise(ok => server.listen({ port: STUB_PORT, host: '127.0.0.1', exclusive: true }, ok))

// sample rows are prepared as the owner of the copy: the server itself may not add or delete reports.
// Needs once on the copy: GRANT postgres TO authenticator;
const db = async (path, method = 'GET', body, role = 'postgres') => {
  const r = await fetch(`${API}/${path}`, { method, headers: { authorization: `Bearer ${jwt({ role })}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: body && JSON.stringify(body) })
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${t}`); return t ? JSON.parse(t) : null
}
const pic = n => `http://stub.localhost:${STUB_PORT}/storage/v1/object/public/destination-images/pic${n}.png`
const id = n => `ad000000-0000-0000-0000-00000000000${n}`
async function seed() {
  for (const t of ['pos_reports', 'inquiries', 'experiences', 'guide_destinations', 'guides', 'destinations']) await db(`${t}?${t === 'guide_destinations' ? 'guide_id' : 'id'}=not.is.null`, 'DELETE')
  const R = { rating_experience: 4, rating_accessibility: 3, rating_authenticity: 4, rating_tranquility: 5, rating_traveler_value: 4 }
  const place = (n, o) => ({ id: id(n), excerpt_en: '', status: 'active', location_lat: null, location_lng: null, transport_price: '', has_guide: false, image_urls: [], assessment_status: 'not_assessed', ...Object.fromEntries(Object.keys(R).map(k => [k, null])), created_at: `2026-12-0${9 - n}T00:00:00Z`, ...o })
  await db('destinations', 'POST', [
    place(1, { slug: 'tad-sample-waterfall', title_en: 'Tad Sample Waterfall', excerpt_en: 'A quiet waterfall on the Bolaven Plateau, a short walk from the road.', region: 'Champasack', district: 'paksxong', location_lat: 15.1836, location_lng: 106.1286, transport_price: '50,000 LAK', has_guide: true, image_urls: [pic(0), pic(2)], assessment_status: 'assessed', ...R }),
    place(2, { slug: 'sample-coffee-farm', title_en: 'Sample Coffee Farm', region: 'Champasack', district: 'paksxong', location_lat: 15.2, location_lng: 106.2, image_urls: [pic(1)] }),
    place(3, { slug: 'sample-mountain-lake', title_en: 'Sample Mountain Lake', region: 'Attapeu', district: 'sanxay', status: 'draft', image_urls: [pic(2)] }),
  ])
  const guide = (n, o) => ({ id: id(n), bio: null, bio_en: null, slug: null, phone: null, contact_phone: null, status: 'active', active: true, verified: false, is_verified: false, featured: false, rating_avg: null, review_count: 0, created_at: `2026-12-0${9 - n}T00:00:00Z`, ...o })
  await db('guides', 'POST', [
    guide(1, { name: 'Somchai Sample', slug: 'somchai-sample', province: 'Champasack', districts: ['paksxong', 'pakse'], bio: 'old text', bio_en: 'Born in Champasack.', experience_years: 8, languages: ['English', 'Lao', 'Thai'], specialties: ['Trekking', 'Coffee & Food'], phone: '020 0000 0000', verified: true, is_verified: true, featured: true, rating_avg: 4.8, review_count: 6 }),
    guide(2, { name: 'Noy Sample', province: 'Attapeu', districts: [], experience_years: 3, languages: ['English', 'Lao'], specialties: [], is_verified: true }),
    guide(3, { name: 'Kham Sample', province: 'Sekong', districts: [], experience_years: 5, languages: ['Lao', 'French'], specialties: [], active: false, status: 'inactive', verified: true, is_verified: true, rating_avg: 4.8, review_count: 6 }),
  ])
  await db('guide_destinations', 'POST', [{ guide_id: id(1), destination_id: id(1) }])
  await db('experiences', 'POST', [
    { id: id(1), slug: 'sample-half-day', title_en: 'Sample Coffee Farm Half Day', category: 'coffee', region: 'Champasack', price_per_person_lak: 350000, status: 'active', featured: true, rating_avg: 4.8, review_count: 6, guide_id: id(1) },
    { id: id(2), slug: 'sample-trek', title_en: 'Sample Two-Day Trek', category: 'trekking', region: 'Attapeu', price_per_person_lak: 1200000, status: 'draft', featured: false, rating_avg: null, review_count: 0, guide_id: id(2) },
  ])
  const msg = (n, o) => ({ id: id(n), phone: null, email: null, country: null, preferred_date: null, group_size: null, status: 'new', contact_via: 'web', destination_id: null, guide_id: null, created_at: `2026-12-2${4 - n}T03:42:00Z`, ...o })
  await db('inquiries', 'POST', [
    msg(1, { name: 'Anna Sample', email: 'anna@example.com', country: 'Germany', group_size: 4, preferred_date: '2027-01-12', destination_id: id(1), message: 'Hello, can we visit the coffee farm on the same day?' }),
    msg(2, { name: 'Lee Sample', phone: '020 0000 0000', contact_via: 'guide_application', message: 'GUIDE APPLICATION\nPhone: 020 0000 0000\nProvince: Champasack' }),
    msg(3, { name: 'Direct Click', contact_via: 'whatsapp', guide_id: id(1), message: 'Contact click: whatsapp', status: 'contacted' }),
  ])
  const [shop] = await db('shops?select=id&order=created_at&limit=1')
  const report = (n, o) => ({ id: id(n), shop_id: shop.id, number: n, kind: 'slow', can_sell: true, info: {}, reported_at: `2026-12-2${n}T03:42:00Z`, created_at: `2026-12-2${n}T03:42:00Z`, ...o })
  for (const row of [
    report(1, { kind: 'menu', status: 'done', answer: 'Price corrected in the menu.', info: { device: {}, lastPrint: 'unreadable', lastQueue: {} } }),
    report(2, { kind: 'pay', can_sell: false, info: { lastQueue: 12, waitingBills: 2, online: false } }),
    report(3, { kind: 'print', note: 'Nothing after payment', info: { lastQueue: 14, lastPrint: { result: 'error', error: 'no paper' }, device: 'Sample tablet' } }),
  ]) await db('pos_reports', 'POST', row)
  await db('site_settings?on_conflict=key', 'POST', { key: 'hero_image_url', value: pic(2) }).catch(() => db('site_settings?key=eq.hero_image_url', 'PATCH', { value: pic(2) }))
}
await seed()
const place = n => db(`destinations?id=eq.${id(n)}`).then(r => r[0]), guide = n => db(`guides?id=eq.${id(n)}`).then(r => r[0])

// ── 1. who may read and write ───────────────────────────────
const call = (body, cookie, path = '/api/admin/db') => fetch(APP + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, cache: r.headers.get('cache-control'), body: await r.json() }))
const TABLES = ['destinations', 'guides', 'experiences', 'inquiries', 'pos_reports']
for (const [who, cookie] of [['no login', null], ['a made-up login cookie', 'admin_session=v1.1.9999999999.aaaaaaaaaaaaaaaaaaaaaa.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']]) {
  for (const table of TABLES) { const r = await call({ table, action: 'list' }, cookie); check(`${who}: cannot read ${table}`, r.status === 401 && !r.body.data, JSON.stringify(r)) }
  check(`${who}: cannot change a message`, (await call({ table: 'inquiries', action: 'update', id: id(1), data: { status: 'closed' } }, cookie)).status === 401)
  check(`${who}: cannot make the server open a link`, (await call({ url: 'https://maps.app.goo.gl/x' }, cookie, '/api/admin/db/map-link')).status === 401)
}
check('public key: no draft place', !(await db('destinations?select=id', 'GET', undefined, 'anon')).some(d => d.id === id(3)))
check('public key: no messages', (await db('inquiries?select=id', 'GET', undefined, 'anon').catch(() => [])).length === 0)

const login = await fetch(`${APP}/api/admin/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"local-test"}' })
const session = login.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.length > 30)
check('login works', login.status === 200 && !!session, String(login.status))
const list = await call({ table: 'inquiries', action: 'list' }, session)
check('signed in: messages are read and never cached', list.body.data?.length === 3 && list.cache === 'no-store', JSON.stringify(list).slice(0, 200))
for (const [name, body] of [
  ['read another table', { table: 'staff', action: 'list' }], ['read site_settings', { table: 'site_settings', action: 'list' }], ['read by a trick name', { table: 'constructor', action: 'list' }],
  ['delete a message', { table: 'inquiries', action: 'delete', id: id(1) }], ['insert a message', { table: 'inquiries', action: 'insert', data: { status: 'closed' } }],
  ['rewrite a message', { table: 'inquiries', action: 'update', id: id(1), data: { status: 'closed', message: 'x' } }], ['other message status', { table: 'inquiries', action: 'update', id: id(1), data: { status: 'x' } }],
  ['rewrite a POS report', { table: 'pos_reports', action: 'update', id: id(3), data: { note: 'x' } }], ['delete a POS report', { table: 'pos_reports', action: 'delete', id: id(3) }], ['add a POS report', { table: 'pos_reports', action: 'insert', data: {} }], ['other report status', { table: 'pos_reports', action: 'update', id: id(3), data: { status: 'x' } }],
  ['change a trip price', { table: 'experiences', action: 'update', id: id(1), data: { price_per_person_lak: 1 } }], ['delete a trip', { table: 'experiences', action: 'delete', id: id(1) }],
  ['empty change', { table: 'experiences', action: 'update', id: id(1), data: {} }],
]) { const r = await call(body, session); check(`signed in: still refused: ${name}`, r.status === 400 || r.status === 403, JSON.stringify(r)) }
check('changing a row that is gone is an error', (await call({ table: 'destinations', action: 'update', id: 'ad000000-0000-0000-0000-0000000000ff', data: { status: 'draft' } }, session)).status === 404)
check('link opener refuses other sites', (await call({ url: 'https://example.com/' }, session, '/api/admin/db/map-link')).body.data?.kind === 'dead')

// ── 2. the page itself ──────────────────────────────────────
const browser = await launch()
const LINKS = { ok: { kind: 'point', exact: true, lat: 14.81, lng: 106.83 }, outside: { kind: 'point', exact: true, lat: 15.2448, lng: 104.8473 }, name: { kind: 'no-point', url: 'https://maps.app.goo.gl/name' }, dead: { kind: 'dead' } }
for (const [dev, size] of [['m', { width: 390, height: 844 }], ['pc', { width: 1440, height: 900 }]]) {
  await seed(); uploads.length = 0
  const phone = dev === 'm', leaks = [], errors = []
  const context = await browser.newContext({ viewport: size, serviceWorkers: 'block', isMobile: phone, hasTouch: phone, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] })
  // the session cookie is "Secure"; Chrome accepts that on localhost
  await context.addCookies([{ name: 'admin_session', value: session.split('=').slice(1).join('='), url: `${APP}/admin` }].map(c => ({ name: c.name, value: c.value, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' })))
  await context.route(u => !['localhost', 'stub.localhost'].includes(u.hostname), r => { const u = r.request().url(); if (u.startsWith('https://maps.google.com/maps?')) return r.fulfill({ contentType: 'text/html', body: `<body style="margin:0;background:#c5efd6;display:grid;place-items:center;height:100vh;font:16px sans-serif">map ${new URL(u).searchParams.get('q')}` }); if (!u.includes('googletagmanager')) leaks.push(u); return r.abort() })
  let linkCalls = 0, net = 'on'
  await context.route('**/api/admin/db/map-link', async r => {
    linkCalls++
    const key = r.request().postDataJSON().url.split('/').pop()
    if (key === 'net') return net === 'on' ? r.fulfill({ json: { ok: true, data: LINKS.ok } }) : r.abort()
    if (key === 'slow') await new Promise(ok => setTimeout(ok, 1500))
    return r.fulfill({ json: { ok: true, data: LINKS[key] ?? LINKS.ok } })
  })
  const page = await context.newPage(); page.on('pageerror', e => errors.push(String(e)))
  const T = (name, ok, extra) => check(`[${dev}] ${name}`, ok, extra)
  const B = (name, exact = true) => page.getByRole('button', { name, exact }), text = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  // a check that reads the database after a tap: a busy computer saves later, so ask until it is so (at most 15 s)
  const soon = async ask => { for (const end = Date.now() + 15000; ; await page.waitForTimeout(100)) { if (await ask()) return true; if (Date.now() > end) return false } }
  const see = async t => page.getByText(t).first().waitFor({ timeout: 6000 }).then(() => true, () => false)
  const shot = async n => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); T(`${n}: nothing wider than the screen`, over <= 0, `${over}px`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${dev}-${n}.png`, fullPage: !(await page.locator('dialog[open]').count()) })
  }
  const nav = async name => { await page.locator('nav').getByRole('button', { name }).click(); await page.waitForTimeout(300) }
  const card = name => page.locator('article').filter({ hasText: name })
  const link = page.getByPlaceholder('ลิงก์หรือตัวเลขพิกัด')
  const paste = async t => { if (await B('ล้าง').count()) await B('ล้าง').click(); await page.evaluate(x => navigator.clipboard.writeText(x), t); await B('วาง').click() }
  const saveBtn = page.locator('form button[type=submit]')

  await page.goto(`${APP}/admin`); await see('Sample Mountain Lake')
  T('places: the draft is listed, with counts', (await text()).includes('ทั้งหมด 3') && (await text()).includes('ฉบับร่าง 1')); await shot('01-places')
  // messages and reports load on their own, after or before the places
  T('badge counts new messages and POS reports', await page.locator('nav').getByText(/^ใหม่ 4$/).waitFor({ timeout: 6000 }).then(() => true, () => false))
  await B('ฉบับร่าง 1').click(); T('filter: drafts only', await page.locator('article').count() === 1); await B('ทั้งหมด 3').click()
  await page.getByPlaceholder('ค้นหาชื่อสถานที่').fill('coffee'); T('search', await page.locator('article').count() === 1); await page.getByPlaceholder('ค้นหาชื่อสถานที่').fill('zzz'); T('search: nothing found says so', await see('ไม่พบสถานที่')); await page.getByPlaceholder('ค้นหาชื่อสถานที่').fill('')

  await card('Sample Mountain Lake').getByRole('button', { name: 'นำขึ้นเว็บ' }).click(); await shot('02-publish-question')
  await page.locator('dialog').getByRole('button', { name: 'นำขึ้นเว็บ' }).click(); await see('นำขึ้นเว็บแล้ว'); T('draft goes live only after the question', (await place(3)).status === 'active')

  // edit
  await card('Tad Sample').getByRole('button', { name: 'แก้ไข' }).click(); await see('ตำแหน่งที่บันทึกไว้'); await page.waitForTimeout(400); await shot('03-edit')
  await page.getByLabel('ชื่อสถานที่ (ภาษาอังกฤษ)').fill('Tad Renamed'); await saveBtn.click()
  T('saved message stays on the list', await see('บันทึกแล้ว') && await see('Tad Renamed แสดงบนเว็บแล้ว')); await page.waitForTimeout(500); await shot('04-saved')
  let p = await place(1); T('rename keeps the web address and everything else', p.slug === 'tad-sample-waterfall' && p.title_en === 'Tad Renamed' && p.location_lat === 15.1836 && p.image_urls.length === 2 && p.rating_tranquility === 5 && p.transport_price === '50,000 LAK' && p.has_guide && p.region === 'Champasack' && p.district === 'paksxong', JSON.stringify(p))

  // add, every answer of the link box
  await B('เพิ่มสถานที่').click(); await page.waitForTimeout(300); await shot('05-add')
  await saveBtn.click(); T('no name: says so', await see('ใส่ชื่อสถานที่ก่อน'))
  await page.getByLabel('ชื่อสถานที่ (ภาษาอังกฤษ)').fill('New Sample Cave!')
  await paste('https://maps.app.goo.gl/ok'); T('link: found', await see('พบตำแหน่งแล้ว') && await see('14.81, 106.83')); await page.waitForTimeout(1200); T('inside Laos: can be saved', await saveBtn.and(page.locator(':enabled')).waitFor({ timeout: 8000 }).then(() => true, () => false)); await shot('06-link-found')
  await paste('https://maps.app.goo.gl/name'); T('link without a place: says so, opens the old link', await see('ลิงก์นี้ไม่มีตำแหน่ง') && await page.getByRole('link', { name: 'เปิดลิงก์เดิม' }).count() === 1); await shot('07-link-no-point')
  await paste('https://maps.app.goo.gl/outside'); await see('จุดนี้อยู่นอกประเทศลาว'); T('outside Laos: saving waits for a yes', !(await saveBtn.isEnabled()) && (await saveBtn.innerText()) === 'กดยืนยันจุดก่อน'); await shot('08-link-outside')
  await B('ยืนยันว่าใช้จุดนี้').click(); await see('ยืนยันแล้วว่าใช้จุดนี้'); T('outside Laos: saving possible after the yes', await saveBtn.and(page.locator(':enabled')).waitFor({ timeout: 8000 }).then(() => true, () => false))
  await paste('https://maps.app.goo.gl/dead'); T('dead link', await see('ลิงก์นี้เปิดไม่ได้')); T('a failed link leaves no old point behind', !(await text()).includes('15.2448'))
  const before = linkCalls; await paste('https://maps.app.goo.gl.evil.com/ok'); T('look-alike address: refused without asking the server', await see('ไม่ใช่ลิงก์ Google Maps') && linkCalls === before); await shot('09-link-other')
  net = 'off'; await paste('https://maps.app.goo.gl/net'); T('no internet: link kept, try again', await see('อ่านลิงก์ไม่ได้') && (await link.inputValue()).endsWith('/net')); await shot('10-link-offline')
  net = 'on'; await B('ลองอีกครั้ง').click(); T('try again works', await see('พบตำแหน่งแล้ว'))
  await paste('https://maps.app.goo.gl/slow'); T('loading shown, saving waits', await see('กำลังอ่านลิงก์') && !(await saveBtn.isEnabled())); await shot('11-link-loading')
  await paste('15.5, 106.5'); await page.waitForTimeout(2200); T('a slow old answer does not replace a newer one', (await text()).includes('15.5, 106.5') && !(await text()).includes('14.81'))
  await link.fill('https://www.google.com/maps/place/X/@1,1,5z/data=!8m2!3d14.9!4d106.9'); T('pasting by hand works too', await see('14.9, 106.9'))
  await link.fill('https://maps.app.goo.gl/ok'); await see('14.81, 106.83'); await link.fill('https://maps.app.goo.gl/up'); T('a second link over the first: the old point is gone at once', !(await text()).includes('14.81, 106.83') && !(await saveBtn.isEnabled()))
  await link.fill('14.81, 106.83'); await see('พิกัด 14.81, 106.83'); await link.press('End'); await link.press('Backspace'); await link.press('Backspace'); await link.pressSequentially('70'); await saveBtn.focus(); T('one corrected digit counts', await see('พิกัด 14.81, 106.7') && !(await text()).includes('พิกัด 14.81, 106.83'))
  await link.fill('https://www.google.com/maps/place/X/@1,1,5z/data=!8m2!3d14.81!4d106.83'); await see('พิกัด 14.81, 106.83'); await link.press('End'); await link.pressSequentially('https://www.google.com/maps/place/Y/@1,1,5z/data=!8m2!3d15.5!4d106.5'); T('a second link behind the first: no guess, no point left', await see('มีมากกว่าหนึ่งตำแหน่ง') && !(await text()).includes('พิกัด 14.81'))
  await link.fill('https://www.google.com/maps/@15.1,106.1,14z'); T('only the middle of the screen: a warning, not "found"', await see('ได้แค่จุดกลางจอแผนที่') && !(await text()).includes('พบตำแหน่งแล้ว'))
  await B('ล้าง').click(); await B('กรอกตัวเลขพิกัดเอง').click(); await page.getByLabel('ละติจูด').fill('15.1'); await page.waitForTimeout(100); T('half a coordinate cannot be saved', (await saveBtn.innerText()) === 'พิกัดยังไม่ถูกต้อง')
  await page.getByLabel('ลองจิจูด').fill('106.4'); await page.waitForTimeout(1200); T('typed numbers', await saveBtn.isEnabled()); await shot('12-typed')
  await page.locator('select').nth(0).selectOption('Attapeu'); await page.locator('select').nth(1).selectOption('sanxay')
  await page.locator('input[type=file]').setInputFiles([{ name: 'ภาพ น้ำตก.png', mimeType: 'image/png', buffer: PICTURES[0] }, { name: 'b.JPG', mimeType: 'image/jpeg', buffer: PICTURES[1] }])
  T('two pictures shown', await page.getByRole('button', { name: /^รูปที่/ }).count() === 2)
  await page.getByRole('button', { name: /^รูปที่ 2/ }).click(); await shot('13-picture'); await B('ลบรูปนี้').click(); T('one picture removed', await page.getByRole('button', { name: /^รูปที่/ }).count() === 1)
  stub.fail = (m, path) => m === 'POST' && path === '/rest/v1/destinations'; await saveBtn.click()
  T('save failed: said, input kept, button says try again', await see('ยังไม่ได้บันทึก') && await page.getByLabel('ชื่อสถานที่ (ภาษาอังกฤษ)').inputValue() === 'New Sample Cave!' && (await saveBtn.innerText()) === 'ลองอีกครั้ง'); await shot('14-save-failed')
  stub.fail = null; let gone; const lost = new Promise(ok => { gone = ok }); stub.lose = (m, path) => { const hit = m === 'POST' && path === '/rest/v1/destinations'; if (hit) gone(); return hit }
  await saveBtn.click(); await lost; await page.waitForFunction(() => document.querySelector('form button[type=submit]')?.innerText === 'ลองอีกครั้ง'); stub.lose = null; await saveBtn.dblclick(); await see('บันทึกแล้ว'); await page.waitForTimeout(500)
  const made = await db('destinations?slug=eq.new-sample-cave'); T('one new place, right values', made.length === 1 && made[0].location_lng === 106.4 && made[0].district === 'sanxay' && made[0].image_urls.length === 1, JSON.stringify(made)); T('the picture was uploaded once', uploads.length === 1 && /^destination-images\/new-sample-cave\/\d+-0\.png$/.test(uploads[0]), uploads.join())

  // unsaved changes, back button, address taken, details
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await page.getByLabel('คำอธิบายสั้น').fill('not saved')
  await page.goBack(); T('back button asks before throwing changes away', await see('ยังไม่ได้บันทึก จะทิ้ง')); await shot('15-unsaved'); await B('แก้ต่อ').click(); T('stay: text kept', await page.getByLabel('คำอธิบายสั้น').inputValue() === 'not saved')
  await page.getByText('รายละเอียดเพิ่มเติม').click(); await B('แก้ที่อยู่หน้าเว็บ').click(); await page.getByLabel('ที่อยู่หน้าเว็บ').fill('new-sample-cave'); await saveBtn.click(); T('address already used: said in words', await see('ที่อยู่หน้าเว็บนี้มีสถานที่อื่นใช้แล้ว'))
  await page.getByLabel('ที่อยู่หน้าเว็บ').fill('sample-coffee-farm'); T('no ratings on the form', await page.getByText('คะแนน').count() === 0 && await page.getByRole('switch', { name: 'มีไกด์พาไป' }).count() === 1); await db(`destinations?id=eq.${id(2)}`, 'PATCH', { assessment_status: 'assessed', rating_experience: 2, rating_traveler_value: 4 }); await shot('16-details')
  await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(400); p = await place(2); T('a save keeps the ratings', p.assessment_status === 'assessed' && p.rating_experience === 2 && p.rating_traveler_value === 4 && p.excerpt_en === 'not saved', JSON.stringify(p))
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await page.getByLabel('คำอธิบายสั้น').fill('x'); await B('ยกเลิก').click(); await B('ทิ้งที่แก้ไว้').click(); await see('ค้นหา'); await page.waitForTimeout(300); T('throw away: back on the list, nothing saved', await page.locator('article').count() === 4 && (await place(2)).excerpt_en === 'not saved')

  // slow internet: edit again at once, back and typing during a save
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await page.getByLabel('คำอธิบายสั้น').fill('second text'); stub.slow = p => p === '/rest/v1/destinations' ? 1500 : 0
  await saveBtn.click(); T('while saving: fields are locked', await page.getByLabel('คำอธิบายสั้น').isDisabled()); await page.goBack(); await page.waitForTimeout(200); T('back while saving: the form stays, no question', await page.locator('form').count() === 1 && await page.locator('dialog').count() === 0)
  await see('บันทึกแล้ว'); await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); T('edit again before the list is fresh: the new text is there', await page.getByLabel('คำอธิบายสั้น').inputValue() === 'second text'); T('still in /admin', page.url().includes('/admin')); stub.slow = null
  await B('ยกเลิก').click(); await page.waitForTimeout(300); T('the slow save is in the database', (await place(2)).excerpt_en === 'second text')
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await B('ลบสถานที่นี้ถาวร').click(); stub.slow = () => 800; stub.fail = m => m === 'DELETE'; await B('ลบถาวร').click(); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); T('closing the question while deleting: the failure is still seen', await see('ยังไม่ได้ลบ')); stub.fail = stub.slow = null; await B('ยกเลิก').last().click(); await page.locator('form').getByRole('button', { name: 'ยกเลิก' }).click(); await page.waitForTimeout(300)

  // changed on another device since this page was loaded; numbers typed by hand and a bad link
  await db(`destinations?id=eq.${id(2)}`, 'PATCH', { location_lat: 15.3, location_lng: 106.4, transport_price: 'from the other phone' }); await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await page.getByLabel('คำอธิบายสั้น').fill('third text'); await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(500)
  p = await place(2); T('a text edit does not undo what another device saved', p.excerpt_en === 'third text' && p.location_lat === 15.3 && p.location_lng === 106.4 && p.transport_price === 'from the other phone', JSON.stringify(p))
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await link.fill('15.3, 106.4'); T('the point already saved: map and message', await see('ตรงกับตำแหน่งที่บันทึกไว้') && await page.locator('iframe').count() === 1); await link.fill('https://example.com/x'); await see('ไม่ใช่ลิงก์ Google Maps'); await B('กรอกตัวเลขพิกัดเอง').click(); await page.getByLabel('ละติจูด').fill('15.2'); await page.getByLabel('ลองจิจูด').fill('106.3')
  T('numbers by hand: the bad link is put away', await link.inputValue() === ''); await link.fill('https://example.com/x'); await see('ไม่ใช่ลิงก์ Google Maps'); await B('ล้าง').click(); T('a bad link and "clear" keep the numbers typed by hand', await page.getByLabel('ละติจูด').inputValue() === '15.2')
  await saveBtn.and(page.locator(':enabled')).click(); await see('บันทึกแล้ว'); await page.waitForTimeout(500); p = await place(2); T('and those numbers are saved', p.location_lat === 15.2 && p.location_lng === 106.3)

  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await B('กรอกตัวเลขพิกัดเอง').click(); await link.fill('https://www.google.com/maps/@15.1,106.1,9z'); T('middle of the screen: warned with the number fields open too', await see('ได้แค่จุดกลางจอแผนที่')); await page.getByLabel('ละติจูด').fill(''); await page.getByLabel('ลองจิจูด').fill(''); await B('ซ่อนช่องตัวเลขพิกัด').click()
  await link.fill('https://example.com/x'); await see('ไม่ใช่ลิงก์ Google Maps'); T('emptied numbers: the warning stays when the fields are hidden', await see('ตำแหน่งเดิมจะถูกลบ')); await page.locator('form').getByRole('button', { name: 'ยกเลิก' }).click(); await B('ทิ้งที่แก้ไว้').click(); await page.waitForTimeout(700)

  // delete
  await card('Sample Coffee Farm').getByRole('button', { name: 'แก้ไข' }).click(); await B('ลบสถานที่นี้ถาวร').click(); await shot('17-delete')
  stub.fail = m => m === 'DELETE'; await B('ลบถาวร').click(); T('delete failed: said', await see('ยังไม่ได้ลบ')); stub.fail = null
  await B('เก็บเป็นฉบับร่างแทน').click(); await see('เก็บเป็นฉบับร่างแล้ว'); T('kept as a draft instead', (await place(2)).status === 'draft'); await page.waitForTimeout(400)
  await card('Tad Renamed').getByRole('button', { name: 'แก้ไข' }).click(); await B('ลบสถานที่นี้ถาวร').click(); await B('ลบถาวร').click(); T('place a customer asked about: refused in words', await see('มีข้อความลูกค้าที่ถามถึง')); await B('ยกเลิก').last().click(); await page.locator('form').getByRole('button', { name: 'ยกเลิก' }).click(); await page.waitForTimeout(400)
  await card('New Sample Cave').getByRole('button', { name: 'แก้ไข' }).click(); await B('ลบสถานที่นี้ถาวร').click(); await B('ลบถาวร').click(); await page.getByText('ลบแล้ว', { exact: true }).waitFor(); T('deleted', (await db('destinations?slug=eq.new-sample-cave')).length === 0); await page.waitForTimeout(400)

  // guides
  await nav('ไกด์'); await see('Kham Sample'); T('guides: the hidden one is listed', await page.locator('article').count() === 3); await shot('20-guides')
  const sw = (who, name) => card(who).getByRole('switch', { name })
  T('verified switch shows what visitors see', await sw('Noy', 'ตรวจตัวตนแล้ว').getAttribute('aria-checked') === 'false')
  await sw('Noy', 'ตรวจตัวตนแล้ว').click(); await see('บันทึกว่าตรวจตัวตนแล้ว'); let g = await guide(2); T('verified: the column the website reads', g.verified === true && g.is_verified === true)
  await sw('Kham', 'แสดงบนเว็บ').click(); await see('Kham Sample: แสดงบนเว็บแล้ว'); g = await guide(3); T('shown: both columns', g.active === true && g.status === 'active')
  await sw('Noy', 'ไกด์แนะนำ').click(); await see('เป็นไกด์แนะนำแล้ว'); T('featured', (await guide(2)).featured)
  stub.fail = m => m === 'PATCH'; await sw('Noy', 'ไกด์แนะนำ').click(); T('switch failed: said, switch stays', await see('ยังไม่ได้บันทึก') && await sw('Noy', 'ไกด์แนะนำ').getAttribute('aria-checked') === 'true'); stub.fail = null
  await card('Somchai').getByRole('button', { name: 'แก้ไข' }).click(); await page.waitForTimeout(300); for (const f of ['ภาษา', 'ความถนัด', 'สถานที่ที่พาไป']) await page.locator('summary').filter({ hasText: f }).click(); await shot('21-guide-edit')
  T('text shown is the one visitors see', await page.getByLabel('แนะนำตัว').inputValue() === 'Born in Champasack.')
  await page.getByLabel('แนะนำตัว').fill('New text'); await B('ฝรั่งเศส').click(); await B('Sample Mountain Lake').click(); await page.locator('input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PICTURES[1] })
  stub.fail = (m, path) => m === 'POST' && path === '/rest/v1/guide_destinations'; await saveBtn.click(); T('half-saved guide: said', await see('ยังไม่ได้บันทึก')); stub.fail = null
  await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(400); g = await guide(1)
  T('guide saved in the columns the website reads', g.bio_en === 'New text' && g.languages_spoken.includes('French') && g.phone === '020 0000 0000' && g.experience_years === 8 && g.profile_photo_url?.includes('/guide-photos/somchai-sample-') && g.slug === 'somchai-sample' && g.districts.length === 2, JSON.stringify(g))
  T('linked places saved, photo uploaded once', (await db(`guide_destinations?guide_id=eq.${id(1)}`)).length === 2 && uploads.filter(u => u.startsWith('guide-photos')).length === 1)
  await db(`guides?id=eq.${id(2)}`, 'PATCH', { verified: false, is_verified: true, active: false, status: 'active', bio: 'old', bio_en: 'new' }); await page.reload(); await see('ค้นหา'); await nav('ไกด์'); await see('Noy Sample')
  T('a guide visitors can see is shown as visible', await sw('Noy', 'แสดงบนเว็บ').getAttribute('aria-checked') === 'true')
  await card('Noy').getByRole('button', { name: 'แก้ไข' }).click(); await page.getByLabel('เบอร์โทร').fill('020 1111 1111'); await page.getByLabel('WhatsApp').fill('020 1111 1111'); await saveBtn.click(); T('WhatsApp without a country code: refused', await see('ต้องขึ้นต้นด้วยรหัสประเทศ')); await page.getByLabel('WhatsApp').fill('+856 20 1111 1111')
  await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(400); g = await guide(2); T('a phone edit changes the phone only', g.contact_phone === '020 1111 1111' && g.contact_whatsapp === '+856 20 1111 1111' && !g.verified && g.is_verified && g.status === 'active' && g.active === false && g.bio === 'old' && g.bio_en === 'new', JSON.stringify(g))
  await card('Somchai').getByRole('button', { name: 'แก้ไข' }).click(); await page.locator('summary').filter({ hasText: 'สถานที่ที่พาไป' }).click(); await B('Sample Mountain Lake').click(); stub.fail = (m, path) => m === 'POST' && path === '/rest/v1/guide_destinations'; await saveBtn.click(); await see('ยังไม่ได้บันทึก'); stub.fail = null
  await B('Sample Mountain Lake').click(); await saveBtn.click(); await see('บันทึกแล้ว'); T('failed halfway, change undone, saved again: the links are back', await soon(async () => (await db(`guide_destinations?guide_id=eq.${id(1)}`)).length === 2))
  // a place deleted since the guides were loaded; a set that stops halfway; unticking everything after a failure
  const links = async () => (await db(`guide_destinations?guide_id=eq.${id(1)}`)).length, openPlaces = async () => { await card('Somchai').getByRole('button', { name: 'แก้ไข' }).click(); await page.locator('summary').filter({ hasText: 'สถานที่ที่พาไป' }).click() }
  await db('destinations', 'POST', [{ id: id(8), slug: 'gone', title_en: 'Gone Soon', status: 'draft' }]); await db('guide_destinations', 'POST', [{ guide_id: id(1), destination_id: id(8) }]); await page.reload(); await see('ค้นหา'); await nav('ไกด์'); await see('Somchai'); await db(`destinations?id=eq.${id(8)}`, 'DELETE')
  await openPlaces(); await B('Sample Mountain Lake').click(); await saveBtn.click(); T('one of the guide\'s places was deleted meanwhile: saved, the others stay', await see('บันทึกแล้ว')); T('only the unticked and the deleted one are gone', await soon(async () => await links() === 1))
  await openPlaces(); await B('Sample Mountain Lake').click(); stub.fail = (m, path) => m === 'DELETE' && path === '/rest/v1/guide_destinations'; await saveBtn.click(); await see('ยังไม่ได้บันทึก'); T('stopped halfway: nothing lost', await links() === 2)
  for (const c of await page.locator('details').filter({ hasText: 'สถานที่ที่พาไป' }).locator('button[aria-pressed=true]').all().then(a => a.reverse())) await c.click()
  stub.fail = null; await saveBtn.click(); await see('บันทึกแล้ว'); T('all unticked after a failure: really none left', await soon(async () => await links() === 0))
  await openPlaces(); await B('Sample Mountain Lake').click(); stub.lose = (m, path) => m === 'DELETE' && path === '/rest/v1/guide_destinations'; await saveBtn.click(); await see('ยังไม่ได้บันทึก'); stub.lose = null; await page.locator('form').getByRole('button', { name: 'ยกเลิก' }).click(); await B('ทิ้งที่แก้ไว้').click(); await page.waitForTimeout(700)
  await openPlaces(); T('answer lost, form left, opened again: shows what is really stored', await links() === 1 && await see('เลือกไว้ 1 แห่ง')); await B('Tad Renamed').click(); await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(400)
  await B('เพิ่มไกด์').click(); await page.getByLabel('ชื่อ-นามสกุล').fill('New Guide'); await page.locator('summary').filter({ hasText: 'สถานที่ที่พาไป' }).click(); await B('Sample Mountain Lake').click()
  stub.fail = (m, path) => m === 'POST' && path === '/rest/v1/guide_destinations'; await saveBtn.click(); await see('ยังไม่ได้บันทึก'); stub.fail = null; await saveBtn.click(); await see('บันทึกแล้ว'); await page.waitForTimeout(400)
  T('new guide: trying again does not add a second one', (await db('guides?name=eq.New%20Guide')).length === 1)
  await card('New Guide').getByRole('button', { name: 'แก้ไข' }).click(); await B('ลบไกด์คนนี้').click(); await shot('22-guide-delete'); await B('ลบถาวร').click(); await page.getByText('ลบแล้ว', { exact: true }).waitFor(); T('guide deleted', (await db('guides?name=eq.New%20Guide')).length === 0); await page.waitForTimeout(400)

  // trips
  await nav('ทริป'); await see('Sample Two-Day Trek'); await shot('30-trips')
  await card('Two-Day').getByRole('switch').click(); await see('เป็นทริปแนะนำแล้ว'); const saved = page.waitForResponse(r => r.url().endsWith('/api/admin/db') && /"status":"active"/.test(r.request().postData() ?? '')); await card('Two-Day').getByLabel('สถานะ').selectOption('active'); await saved; let t = (await db(`experiences?id=eq.${id(2)}`))[0]; T('trip: featured and shown', t.featured && t.status === 'active')
  await card('Two-Day').getByLabel('สถานะ').selectOption('inactive'); await page.waitForTimeout(600); await page.reload(); await see('ค้นหา'); await nav('ทริป'); T('a trip that is off stays on the list', await see('Sample Two-Day Trek'))

  // messages
  await nav('ข้อความ'); await see('Anna Sample'); await shot('40-messages'); T('reply by e-mail only when there is one', await card('Anna').getByRole('link', { name: 'ตอบทางอีเมล' }).count() === 1 && await card('Lee').getByRole('link', { name: 'ตอบทางอีเมล' }).count() === 0)
  await card('Anna').getByRole('button', { name: 'ติดต่อแล้ว' }).click(); T('message: contacted', await soon(async () => (await db(`inquiries?id=eq.${id(1)}`))[0].status === 'contacted' && await card('Anna').count() === 0))
  await B('ทั้งหมด').click(); T('all: a tap on a contact button is not shown as a person', await page.locator('article').count() === 3 && await see('มีคนกดปุ่มติดต่อไกด์')); await shot('41-messages-all')
  T('message: phone to tap and the number the visitor saw', await card('Lee').locator('a[href="tel:02000000000"]').count() === 1 && await card('Lee').getByText('เลขที่ AD000000').count() === 1)
  await card('Lee').getByRole('button', { name: 'ปิดเรื่อง' }).click(); T('message: closed', await soon(async () => (await db(`inquiries?id=eq.${id(2)}`))[0].status === 'closed'))
  await B('ปิดแล้ว').click(); await card('Lee').getByRole('button', { name: 'เปิดเรื่องอีกครั้ง' }).click(); T('message: opened again', await soon(async () => (await db(`inquiries?id=eq.${id(2)}`))[0].status === 'contacted')); await B('ทั้งหมด').click()
  stub.fail = (m, path) => path === '/rest/v1/inquiries'; await B('โหลดใหม่').click(); T('loading failed: said', await see('โหลดข้อความไม่ได้')); stub.fail = null; await B('ลองอีกครั้ง').click(); T('loading again works', await see('Anna Sample'))

  // POS reports
  await B('ปัญหา POS 2').click(); await see('พิมพ์ไม่ออก'); await shot('42-reports')
  T('reports: the one that stops selling is first, the fixed one last', (await page.locator('article b').allInnerTexts()).join() === '2 รับเงินไม่ได้,3 พิมพ์ไม่ออก,1 เมนูหรือราคาผิด', (await page.locator('article b').allInnerTexts()).join())
  T('reports: facts are shown', (await text()).includes('คิวล่าสุด 12 · บิลรอส่ง 2 · ตอนแจ้งไม่มีเน็ต') && (await text()).includes('พิมพ์ครั้งล่าสุดไม่สำเร็จ: no paper') && (await text()).includes('ผลตรวจ: Price corrected'))
  await card('พิมพ์ไม่ออก').getByRole('button', { name: 'แก้แล้ว' }).click(); T('report: closed', await soon(async () => (await db(`pos_reports?id=eq.${id(3)}`))[0].status === 'done'))
  await card('พิมพ์ไม่ออก').getByRole('button', { name: 'เปิดเรื่องอีกครั้ง' }).click(); T('report: opened again', await soon(async () => (await db(`pos_reports?id=eq.${id(3)}`))[0].status === 'new'))
  stub.fail = (m, path) => path === '/rest/v1/pos_reports'; await B('โหลดใหม่').click(); T('reports failed to load: said', await see('โหลดเรื่องที่พนักงานแจ้งไม่ได้')); stub.fail = null; await B('ลองอีกครั้ง').click(); T('reports load again', await see('Nothing after payment'))

  // site settings
  await nav('ตั้งค่าเว็บ'); await see('ใช้อยู่บนหน้าแรก'); await page.waitForTimeout(300); await shot('50-settings')
  await page.locator('input[type=file]').first().setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: PICTURES[1] }); await see('รูปใหม่ ยังไม่ได้บันทึก'); await shot('51-hero-preview')
  const hero = () => db('site_settings?key=eq.hero_image_url').then(r => r[0].value); T('nothing changes before save', (await hero()) === pic(2))
  await saveBtn.click(); T('hero saved', await see('เปลี่ยนรูปใหญ่หน้าแรกแล้ว') && /site-assets\/hero-\d+\.png$/.test(await hero()), await hero())
  // a phone photo: lying on its side, with the place it was taken, larger than the website needs
  const photo = await phonePhoto(page); T('the sample photo says where it was taken', photo.includes('Exif') && photo.includes(PLACE))
  await page.locator('input[type=file]').first().setInputFiles({ name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: photo }); await see('รูปใหม่ ยังไม่ได้บันทึก'); sent.length = 0
  await saveBtn.click(); T('phone photo saved', await see('เปลี่ยนรูปใหญ่หน้าแรกแล้ว') && /site-assets\/hero-\d+\.jpg$/.test(await hero()), await hero())
  T('the place is not in the uploaded picture', sent.length === 1 && sent[0].includes(Buffer.from([0xff, 0xd8, 0xff])) && !sent[0].includes('Exif') && !sent[0].includes(PLACE), `${sent.length}`)
  const kept = await sizeOf(page, sent[0]); T('upright and not larger than 1600', kept === '1067x1600', kept)
  await page.locator('input[type=file]').first().setInputFiles({ name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') }); await see('รูปใหม่ ยังไม่ได้บันทึก'); sent.length = 0
  await saveBtn.click(); T('a file that is no picture is explained and not sent', await see('เปิดไฟล์รูปนี้ไม่ได้') && sent.length === 0); await shot('52-bad-picture'); await B('ยกเลิก').click(); await B('ทิ้งที่แก้ไว้').click()
  await B('เอารูปออก').click(); await page.locator('dialog').getByRole('button', { name: 'เอารูปออก' }).click(); T('hero removed', await see('เอารูปออกแล้ว') && (await hero()) === '')
  const airbnb = () => db('site_settings?key=eq.airbnb_url').then(r => r[0]?.value), linkBox = page.getByLabel('ลิงก์ Airbnb'), saveLink = B('บันทึกลิงก์')
  await db('site_settings?key=eq.airbnb_url', 'DELETE'); await page.reload(); await nav('ตั้งค่าเว็บ'); await see('หน้าแรกไม่แสดงแถบห้องพัก')
  for (const wrong of ['http://www.airbnb.com/rooms/1', 'https://airbnb.com.evil.test/rooms/1', 'https://evil.test/https://www.airbnb.com/rooms/1', 'https://www.airbnb.com@evil.test/rooms/1', 'https://notairbnb.com/rooms/1', 'https://www.airbnb.com/', 'javascript:alert(1)//airbnb.com/rooms/1']) {
    await linkBox.fill(wrong); await saveLink.click(); T(`Airbnb link refused on the page: ${wrong}`, await see('ลิงก์นี้ใช้ไม่ได้'))
    T('… and by the server', await page.evaluate(value => fetch('/api/admin/db', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: 'site_settings', action: 'upsert', data: { key: 'airbnb_url', value } }) }).then(r => r.status), wrong) === 403)
  }
  T('refused links are not saved', (await airbnb()) === undefined); await shot('52-airbnb-refused')
  await linkBox.fill(' https://www.airbnb.com/rooms/123456?adults=2&source=x '); await saveLink.click(); T('Airbnb link saved without the tracking part', await see('แถบห้องพักจะขึ้นท้ายหน้าแรก') && (await airbnb()) === 'https://www.airbnb.com/rooms/123456', await airbnb())
  await page.reload(); await nav('ตั้งค่าเว็บ'); await see('แถบห้องพักแสดงอยู่ท้ายหน้าแรก'); T('Airbnb link is there after loading the page again', await linkBox.inputValue() === 'https://www.airbnb.com/rooms/123456'); await shot('53-airbnb')
  await linkBox.fill(''); await saveLink.click(); T('emptied: hidden again', await see('ซ่อนแถบห้องพักแล้ว') && (await airbnb()) === '')

  // the site-wide Thai/Lao font rule must not reach this page or a printed receipt
  for (const lang of ['lo', 'th']) {
    const fonts = await page.evaluate(l => {
      const html = document.documentElement, was = html.getAttribute('data-lang'), bill = document.createElement('div'), first = e => getComputedStyle(e).fontFamily.split(',')[0].replaceAll('"', '')
      bill.className = 'rcpt'; bill.innerHTML = '<span>1</span>'; document.body.append(bill); html.setAttribute('data-lang', l)
      const found = [first(document.querySelector('nav button')), first(bill.firstChild)]
      bill.remove(); html.setAttribute('data-lang', was); return found
    }, lang)
    T(`fonts with the site in ${lang}: /admin and receipts keep their own`, fonts.join() === 'IBM Plex Sans Thai,Inter', fonts.join())
  }

  // empty copy, expired login, logout
  await db('inquiries?id=not.is.null', 'DELETE'); await nav('ข้อความ'); await B('โหลดใหม่').click(); T('no messages at all: says so', await see('ยังไม่มีข้อความจากลูกค้า'))
  const jar = await context.cookies(); await context.clearCookies(); await B('โหลดใหม่').click(); T('login expired: says so, with a way back in', await see('หมดเวลาเข้าสู่ระบบแล้ว') && await page.getByRole('link', { name: 'เข้าสู่ระบบใหม่' }).count() === 1); await shot('60-login-expired'); await context.addCookies(jar)
  await B(phone ? 'เมนู' : 'ออกจากระบบ').click(); await shot('61-menu'); await page.locator('dialog').getByRole('button', { name: 'ออกจากระบบ' }).click(); await page.waitForURL('**/admin/login'); T('logged out', true)
  T('nothing tried to leave the machine', !leaks.length, leaks.join().slice(0, 300)); T('no page errors', !errors.length, errors.join().slice(0, 300))
  await context.close()
}
await browser.close(); server.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
