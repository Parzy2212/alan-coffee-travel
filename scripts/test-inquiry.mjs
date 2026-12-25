// Requests from visitors (/api/inquiry, the form on guide, trip and become-a-guide pages) and guides' hidden contact details,
// against a LOCAL database copy that has migrations 091 and 092, with invented data. Never the real project.
//   COPY_API=http://localhost:3213 COPY_JWT_SECRET=… node scripts/test-inquiry.mjs [http://localhost:3150] [shotsDir]
// Build and start the app as scripts/test-admin.mjs says, with NEXT_PUBLIC_GUIDES=open (lib/guides-open.ts). The tables used here are emptied first.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { jwt, launch } from './local-copy-browser.mjs'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3], API = process.env.COPY_API ?? 'http://localhost:3213'
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
let bad = 0
const T = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

const stub = { fail: false, lose: false, answer: null }, seen = []
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), chunks = []; for await (const c of req) chunks.push(c)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const json = (b, s = 200) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.method === 'OPTIONS') return json({})
  if (!u.pathname.startsWith('/rest/v1/')) return json([])
  const server = req.headers.apikey === 'local', rpc = u.pathname.endsWith('/submit_inquiry')
  if (!server && req.method !== 'GET') seen.push(`${req.method} ${u.pathname}`)
  if (rpc && stub.fail) return json({ message: 'fake outage' }, 500)
  if (rpc && stub.answer) return json(stub.answer)
  const h = { authorization: `Bearer ${jwt({ role: server ? 'service_role' : 'anon' })}` }
  for (const k of ['accept', 'content-type', 'prefer', 'range']) if (req.headers[k]) h[k] = req.headers[k]
  const r = await fetch(API + u.pathname.slice(8) + u.search, { method: req.method, headers: h, body: chunks.length ? Buffer.concat(chunks) : undefined })
  if (rpc && stub.lose) return json({ message: 'answer lost' }, 502)
  res.writeHead(r.status, { ...cors, 'content-type': r.headers.get('content-type') ?? 'application/json' }); res.end(Buffer.from(await r.arrayBuffer()))
})
await new Promise(ok => server.listen(54999, '127.0.0.1', ok))
const db = async (path, method = 'GET', body, role = 'service_role') => {
  const r = await fetch(`${API}/${path}`, { method, headers: { authorization: `Bearer ${jwt({ role })}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: body && JSON.stringify(body) })
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${t}`); return t ? JSON.parse(t) : null
}
const rows = () => db('inquiries?select=*&order=created_at')
const reset = () => Promise.all([db('inquiries?id=not.is.null', 'DELETE'), db('inquiry_sends?scope=not.is.null', 'DELETE')])

const G = 'ae000000-0000-0000-0000-000000000001', E = 'ae000000-0000-0000-0000-000000000002', SECRET = ['8562000000001', '020 0000 0002', 'line-private', 'tele-private', 'fb-private']
await reset(); for (const t of ['experiences', 'guide_destinations', 'guides']) await db(`${t}?${t === 'guide_destinations' ? 'guide_id' : 'id'}=not.is.null`, 'DELETE')
const guide = { name: 'Test Guide', status: 'active', province: 'Attapeu', languages: ['Thai', 'Lao'], contact_whatsapp: SECRET[0], phone: SECRET[1], contact_phone: SECRET[1], contact_line: SECRET[2], contact_telegram: SECRET[3], facebook: SECRET[4] }
await db('guides', 'POST', [{ ...guide, id: G, slug: 'test-guide' }, { ...guide, id: 'ae000000-0000-0000-0000-000000000003', slug: null, name: 'No Page' }])
await db('experiences', 'POST', [{ id: E, slug: 'test-trip', title_en: 'Test Trip', status: 'active', guide_id: G, category: 'nature', region: 'Attapeu' }])

const CODE = '</script><script>window.HIT=1</script><img src=x onerror="window.HIT=2">'
// ── the server route ──
const uuid = () => crypto.randomUUID()
const post = async (body, headers = { 'content-type': 'application/json' }) => { const r = await fetch(`${APP}/api/inquiry`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, (await r.json()).result].join(' ') }
const good = { kind: 'web', name: 'Test Visitor', phone: '020 1234 5678', email: '', message: 'hello' }
for (const [name, body, want, h] of [
  ['not JSON', 'x', '400 invalid'], ['null', 'null', '400 invalid'], ['form type of another site', JSON.stringify({ ...good, id: uuid() }), '415 invalid', { 'content-type': 'text/plain' }],
  ['too large', { ...good, id: uuid(), message: 'x'.repeat(21000) }, '413 invalid'], ['no id', good, '400 invalid'], ['no way to answer', { ...good, id: uuid(), phone: ' ' }, '400 invalid'],
  ['bad date', { ...good, id: uuid(), date: '2026-13-45' }, '400 invalid'], ['half a person', { ...good, id: uuid(), group: 1.5 }, '400 invalid'], ['objects instead of text', { ...good, id: uuid(), name: { a: 1 } }, '400 invalid'],
  ['30 February', { ...good, id: uuid(), date: '2026-02-30' }, '400 invalid'], ['a million people', { ...good, id: uuid(), group: 1e10 }, '400 invalid'], ['minus people', { ...good, id: uuid(), group: -1e10 }, '400 invalid'], ['a zero character', { ...good, id: uuid(), message: 'a\0b' }, '400 invalid'],
  ['old click kind', { ...good, id: uuid(), kind: 'whatsapp' }, '400 invalid'],
]) { const got = await post(body, h); T(`route: ${name}`, got === want, got) }
T('route: refused ones left nothing', (await rows()).length === 0)
const same = uuid(); await Promise.all([1, 2, 3].map(() => post({ ...good, id: same }))); T('route: the same request three times at once is saved once', (await rows()).length === 1)
const many = await Promise.all(Array.from({ length: 7 }, () => post({ ...good, id: uuid() }))); T('route: 5 an hour, also when all come at once', many.filter(x => x === '200 saved').length === 4 && many.filter(x => x === '429 too_many').length === 3, many.join())
T('route: cannot be read', (await fetch(`${APP}/api/inquiry`)).status === 405)

// ── what the public key can reach ──
for (const c of ['*', 'phone', 'contact_whatsapp', 'contact_line', 'facebook', 'user_id']) T(`public key: guides.${c} refused`, await db(`guides?select=${c}`, 'GET', undefined, 'anon').then(() => false, () => true))
T('public key: cannot write a request', await db('inquiries', 'POST', { name: 'x', message: 'x' }, 'anon').then(() => false, () => true))
T('public key: cannot call the function', await db('rpc/submit_inquiry', 'POST', { p_id: uuid(), p_scope: 'x', p_kind: 'web', p_name: 'x', p_phone: '123456', p_email: null, p_message: 'x' }, 'anon').then(() => false, () => true))

// ── the pages ──
const browser = await launch()
async function open(path, { w = 390, lang = 'th' } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: w < 700 ? 800 : 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' }); await c.addInitScript(l => localStorage.setItem('alan_lang', l), lang)
  const p = await c.newPage(); p.sent = []; p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('response', async r => { if (/json|html|x-component/.test(r.headers()['content-type'] ?? '')) p.sent.push(await r.text().catch(() => '')) })
  await p.goto(APP + path, { waitUntil: 'load' }); await p.waitForTimeout(700); return p
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }) }
const field = (p, n) => p.locator('form').getByLabel(n)
const send = p => p.locator('form button[type=submit]').click()
for (const path of ['/guides', '/guides/test-guide', '/experiences', '/experiences/test-trip']) {
  const p = await open(path, { w: 1440 }), all = p.sent.join('\n') + await p.content()
  T(`${path}: the page opens`, (await p.content()).includes(path.includes('exp') ? 'Test Trip' : 'Test Guide'))
  T(`${path}: no contact details of the guide in the page or its data`, !SECRET.some(x => all.includes(x)) && await p.locator('main a[href*="wa.me/8562000000001"], main a[href*="line.me"], main a[href*="t.me"]').count() === 0, SECRET.filter(x => all.includes(x)).join()); await p.context().close()
}
{ const p = await open('/guides'); T('guide without a page: ask the shop', (await p.locator('main a[href*="wa.me"]').first().getAttribute('href')).includes('wa.me/8562094366635')); await p.context().close() }

for (const [path, w, lang] of [['/guides/test-guide', 390, 'th'], ['/experiences/test-trip', 320, 'lo'], ['/guides/test-guide', 1440, 'en'], ['/become-a-guide', 320, 'th'], ['/become-a-guide', 390, 'lo'], ['/become-a-guide', 768, 'th'], ['/become-a-guide', 1440, 'en']]) {
  const p = await open(path, { w, lang }), N = `${path} ${w} ${lang}`, dialog = path !== '/become-a-guide'
  if (dialog) await p.locator('main button', { hasText: { th: 'ถามเรื่อง', lo: 'ຖາມເລື່ອງ', en: 'Ask about' }[lang] }).last().click()
  const root = dialog ? 'dialog' : 'main'
  const r = await p.evaluate(root => { const e = document.querySelector(root); return { over: Math.max(document.documentElement.scrollWidth - innerWidth, e.scrollWidth - e.clientWidth), wide: [...document.querySelectorAll('main *, dialog *')].filter(x => x.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map(x => x.tagName + ':' + x.textContent.slice(0, 30)), small: [...e.querySelectorAll('a,button,input,textarea')].filter(x => x.getBoundingClientRect().height < 43.9).map(x => x.textContent || x.type) } }, root)
  T(`${N}: fits, 44px`, r.over <= 0 && !r.small.length, JSON.stringify(r)); await p.evaluate(axe)
  const a = await p.evaluate(root => axe.run(root, { runOnly: ['wcag2a', 'wcag2aa'] }), root); T(`${N}: axe`, !a.violations.length, a.violations.map(v => v.id + ' ' + v.nodes[0].html.slice(0, 120)).join('\n')); T(`${N}: no page errors`, !p.errs.length, p.errs.join()); await shot(p, `${path.slice(1).replace(/\W+/g, '_')}-${lang}-${w}`); await p.context().close()
}

for (const [table, id, path, change] of [['guides', G, '/guides/test-guide', { name: `Test Guide ${CODE}`, bio: CODE }], ['experiences', E, '/experiences/test-trip', { title_en: `Test Trip ${CODE}`, summary_en: CODE }]]) {
  const [old] = await db(`${table}?id=eq.${id}`); await db(`${table}?id=eq.${id}`, 'PATCH', change); const p = await open(path)
  T(`${path}: code typed into a row is shown as letters and never runs`, await p.locator('h1', { hasText: 'window.HIT=1' }).count() === 1 && await p.evaluate(() => window.HIT === undefined)); await p.context().close()
  await db(`${table}?id=eq.${id}`, 'PATCH', Object.fromEntries(Object.keys(change).map(k => [k, old[k]])))
}

await reset(); seen.length = 0
{ const p = await open('/guides/test-guide'); await p.locator('main button', { hasText: 'ถามเรื่องไกด์คนนี้' }).last().click()
  await field(p, 'ชื่อ').fill('สมชาย ทดสอบ'); await field(p, 'ข้อความ').fill('อยากไปน้ำตก'); await send(p); T('no way to answer: said, nothing sent', await p.getByText('กรุณาใส่เบอร์โทรหรืออีเมล').count() === 1 && (await rows()).length === 0)
  await field(p, 'ชื่อ').fill(' '); await send(p); T('only a space as the name: the right words', await p.getByText('กรุณาใส่ชื่อและข้อความ').count() === 1); await field(p, 'ชื่อ').fill('สมชาย ทดสอบ')
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); T('Escape closes', !await p.locator('dialog').isVisible()); await p.locator('main button', { hasText: 'ถามเรื่องไกด์คนนี้' }).last().click(); T('opened again: the text is still there', await field(p, 'ข้อความ').inputValue() === 'อยากไปน้ำตก')
  await field(p, 'WhatsApp หรือเบอร์โทร').fill('๐๒๐ ๕๕๕๕ ๕๕๕๕'); await field(p, /จำนวนคน/).fill('3')
  stub.fail = true; await send(p); await p.getByRole('alert').getByText('ยังยืนยันไม่ได้').waitFor(); T('failure: said, no success, text kept', await p.getByText('ได้รับข้อความแล้ว').count() === 0 && await field(p, 'ข้อความ').inputValue() === 'อยากไปน้ำตก' && (await rows()).length === 0); await p.waitForTimeout(200); T('failure: the notice is fully on the screen', await p.locator('dialog [role=alert]').evaluate(e => { const r = e.getBoundingClientRect(), d = e.closest('dialog').getBoundingClientRect(); return r.top >= d.top && r.bottom <= d.bottom + 1 })); await shot(p, 'failed')
  const wa = decodeURIComponent(await p.getByRole('alert').getByRole('link').getAttribute('href')); T('failure: the same text ready for WhatsApp', wa.includes('8562094366635') && wa.includes('อยากไปน้ำตก') && wa.includes('๐๒๐ ๕๕๕๕ ๕๕๕๕'))
  stub.fail = false; stub.answer = 'something new'; await send(p); await p.waitForTimeout(700); T('strange answer is not a success', await p.getByText('ได้รับข้อความแล้ว').count() === 0); stub.answer = null
  await p.context().setOffline(true); await send(p); await p.waitForTimeout(700); T('no internet: said, text kept', await p.locator('dialog [role=alert]').count() === 1 && await field(p, 'ชื่อ').inputValue() === 'สมชาย ทดสอบ'); await p.context().setOffline(false)
  stub.lose = true; await send(p); await p.waitForTimeout(700); T('saved but the answer got lost: not called a success', await p.getByText('ได้รับข้อความแล้ว').count() === 0 && (await rows()).length === 1); stub.lose = false
  await send(p); await p.getByText('ได้รับข้อความแล้ว').waitFor(); const all = await rows(), r = all[0]
  T('sent again: still one row, all fields right', all.length === 1 && r.name === 'สมชาย ทดสอบ' && r.phone === '020 5555 5555' && r.group_size === 3 && r.guide_id === G && r.contact_via === 'web' && r.message === 'อยากไปน้ำตก', JSON.stringify(all)); T('the number shown is the number in /admin', await p.getByText(r.id.slice(0, 8).toUpperCase()).count() === 1); await shot(p, 'saved')
  await p.locator('dialog button').click(); await p.waitForTimeout(300); T('close', !await p.locator('dialog').isVisible()); await p.locator('main button', { hasText: 'ถามเรื่องไกด์คนนี้' }).last().click(); T('after a sent one the form starts empty', await field(p, 'ข้อความ').inputValue() === ''); await p.context().close() }
{ const p = await open('/experiences/test-trip'); await p.locator('main button', { hasText: 'ถามเรื่องทริปนี้' }).last().click(); await field(p, 'ชื่อ').fill('A'); await field(p, 'อีเมล').fill('a@example.test'); await field(p, 'ข้อความ').fill('first')
  stub.lose = true; await send(p); await p.waitForTimeout(700); stub.lose = false; await field(p, 'ข้อความ').fill('changed after the lost answer'); await send(p); await p.getByText('ได้รับข้อความแล้ว').waitFor()
  T('text changed after a lost answer is not lost', (await rows()).some(x => x.message === 'changed after the lost answer' && x.experience_id === E && x.guide_id === G)); await p.context().close() }
{ const c = await browser.newContext({ serviceWorkers: 'block' }); await c.addInitScript(() => { localStorage.setItem('alan_lang', 'th'); delete crypto.randomUUID; Object.getPrototypeOf(crypto).randomUUID = undefined; AbortSignal.timeout = undefined }); const p = await c.newPage(); await p.goto(APP + '/become-a-guide'); await p.waitForTimeout(700)
  await field(p, 'ชื่อ').fill('Old Phone'); await field(p, 'อีเมล').fill('old@example.test'); await send(p); await p.waitForTimeout(1500); T('older iPhone (no randomUUID, no AbortSignal.timeout): saved', (await rows()).some(x => x.name === 'Old Phone')); await c.close() }
await reset()
{ const p = await open('/become-a-guide'); await field(p, 'ชื่อ').fill('Guide Test'); await field(p, 'WhatsApp หรือเบอร์โทร').fill('020 7777 7777'); await field(p, /แขวง/).fill('Attapeu'); await field(p, /ภาษาที่พูดได้/).fill('Lao, Thai'); const b = p.locator('form button[type=submit]'); await b.dblclick(); await p.getByText('ได้รับข้อความแล้ว').waitFor(); const all = await rows()
  T('guide application: double click saves once', all.length === 1 && all[0].contact_via === 'guide_application' && all[0].phone === '020 7777 7777' && all[0].message === 'Province: Attapeu\nLanguages and other: Lao, Thai', JSON.stringify(all)); await p.context().close() }
{ for (let i = 0; i < 5; i++) await post({ ...good, id: uuid() }); const p = await open('/become-a-guide'); await field(p, 'ชื่อ').fill('Late'); await field(p, 'อีเมล').fill('late@example.test'); await send(p); await p.getByRole('alert').getByText('ลองใหม่ในอีก 1 ชั่วโมง').waitFor(); T('too many: said, text kept', await field(p, 'ชื่อ').inputValue() === 'Late'); await p.context().close() }
T('pages never write with the public key', !seen.length, seen.join())
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await browser.close(); server.close(); process.exit(bad ? 1 : 0)
