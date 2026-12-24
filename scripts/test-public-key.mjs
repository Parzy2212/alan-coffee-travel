// After 087 + 088 on a LOCAL copy: the pages staff use still load, a signed-out visitor reads nothing of the shop,
// and /admin uploads pictures through a server-signed link. See scripts/local-copy-browser.mjs for the setup.
//   node scripts/test-public-key.mjs [http://localhost:3150] [shotsDir]
// For the /admin part the app must run with ADMIN_PASSWORD=local-test, any ADMIN_SESSION_SECRET and
// SUPABASE_SERVICE_ROLE_KEY=local (dummy values): this script answers the server's own calls on port 54999
// (stub.localhost must resolve to 127.0.0.1 for the app's process; on Windows preload a dns.lookup override).
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { launch, openContext, STUB } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const OWNER = { id: 'ce000000-0000-0000-0000-00000000000a', email: 'ceo-owner@local.test' }, CASHIER = { id: 'ce000000-0000-0000-0000-00000000000c', email: 'ceo-cashier@local.test' }
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await launch(), all = []
const open = async o => { const x = await openContext(browser, o); all.push(x); x.refused = []
  x.page.on('response', async r => { if (r.url().includes(STUB) && r.status() >= 400) x.refused.push(`${r.status()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => '')).slice(0, 90)}`) }); return x }

// 1) signed out: every shop table refuses, the public ones answer
{ const { context, page } = await open(); await page.goto(APP + '/login')
  const get = t => page.evaluate(u => fetch(u).then(async r => [r.status, (await r.text()).length]), `http://${STUB}/rest/v1/${t}?select=*&limit=5`)
  if ((await get('categories'))[0] !== 200) throw new Error('probe was not answered by the local copy')
  const open_ = []; for (const t of ['recipes', 'inventory', 'menu_variants', 'loyalty_settings', 'shops', 'alerts', 'alan_quests', 'alan_insights', 'loyalty_transactions', 'orders', 'staff', 'employees', 'customers', 'cash_flow', 'v_today_stats']) { const [s, len] = await get(t); if (s < 400 && len > 2) open_.push(t) }
  check('signed out: no shop table answers with rows', !open_.length, open_.join())
  await context.close() }

// 2) staff pages: no request is refused, and the menu is on the POS screen
const visit = async (who, name, path, want, size) => { const { context, page, refused } = await open({ signedIn: who, users: { [who.email]: who }, size }); await page.goto(APP + path)
  const seen = await page.getByText(want).filter({ visible: true }).first().waitFor({ timeout: 20000 }).then(() => true, () => false); await page.waitForTimeout(2500)
  check(`${name} ${path} shows "${want}", nothing refused`, seen && !refused.length, [...new Set(refused)].join(' | ')); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}${path.replace(/\W+/g, '-')}.png` }); await context.close() }
for (const f of [
  () => visit(CASHIER, 'cashier', '/pos', 'Americano'), () => visit(OWNER, 'owner', '/pos', 'Americano'),
  () => visit(OWNER, 'owner', '/cafe', 'ยอดขาย (วันนี้)'), () => visit(OWNER, 'owner', '/cafe?tab=menu', 'บันทึก extra shot'),
  () => visit(OWNER, 'owner', '/cafe?tab=stock', 'กาแฟ'), () => visit(OWNER, 'owner', '/cafe/health-check', 'เมนู'),
  () => visit(OWNER, 'owner', '/owner', '7 วันล่าสุด', { width: 390, height: 844 }), () => visit(CASHIER, 'cashier', '/queue', 'คิว'),
]) await f().catch(e => check('case crashed', false, String(e).slice(0, 200)))

// 3) /admin pictures
const seenByServer = []
const server = createServer((q, r) => { seenByServer.push(`${q.method} ${q.url} upsert=${q.headers['x-upsert']}`); r.setHeader('content-type', 'application/json')
  if (q.url.includes('/rpc/admin_login_attempt')) return r.end(JSON.stringify([{ allowed: true, retry_after: 0 }]))
  if (q.url.includes('/object/upload/sign/')) return r.end(JSON.stringify({ url: q.url.replace('/storage/v1', '') + '?token=signed-by-server' }))
  r.end(q.method === 'GET' ? '[]' : '[{"key":"hero_image_url"}]') }).listen(54999)
{ const uploads = []
  const { context, page } = await open({ intercept: (u, q) => { if (u.pathname.startsWith('/storage/') && q.method() !== 'GET') { uploads.push(`${q.method()} ${u.pathname}${u.search}`); return { status: 200, body: { Key: 'x' } } } } })
  const post = b => page.evaluate(x => fetch('/api/admin/db', { method: 'POST', headers: { 'content-type': 'application/json' }, body: x }).then(r => r.status), JSON.stringify(b))
  await page.goto(APP + '/login')
  check('upload link without the admin sign-in: refused', await post({ action: 'sign_upload', data: { bucket: 'site-assets', path: 'x.jpg' } }) === 401)
  const st = await page.evaluate(() => fetch('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"local-test"}' }).then(r => r.status))
  check('admin sign-in on the test server', st === 200, String(st))
  await page.goto(APP + '/admin')
  for (const [b, p] of [['staff-photos', 'x.jpg'], ['clock-proofs', 'x.jpg'], ['site-assets', '../staff-photos/x.jpg'], ['site-assets', '%2e%2e/staff-photos/x.jpg'], ['site-assets', '..\\staff-photos\\x.jpg'], ['site-assets', 'a/%2e%2e/%2e%2e/%2e%2e/rest/v1/rpc/x'], ['site-assets', 'a b.jpg'], ['site-assets', 'x.jpg?y'], ['site-assets', './x.jpg'], ['site-assets', ''], ['site-assets', '/x'], [null, 'x']]) check(`upload link for ${b} "${p}": refused`, await post({ action: 'sign_upload', data: { bucket: b, path: p } }) === 400)
  await page.getByText('ตั้งค่าเว็บ', { exact: true }).first().click()
  await page.locator('input[type=file]').first().setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
  await page.getByRole('button', { name: 'บันทึก', exact: true }).first().click()
  const ok = await page.getByText('เปลี่ยนรูปใหญ่หน้าแรกแล้ว').waitFor({ timeout: 10000 }).then(() => true, () => false)
  check('/admin homepage picture: uploaded with the signed link, address saved', ok && uploads.length === 1 && /\/object\/upload\/sign\/site-assets\/hero-\d+\.png\?token=signed-by-server/.test(uploads[0]) && seenByServer.some(x => x.includes('upload/sign/site-assets/hero-')), uploads.join())
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-hero-uploaded.png` })
  await context.close() }
server.close()
// the copied rows point at the real site's public pictures; those requests are blocked like every other one
const leaks = all.flatMap(x => x.leaks).filter(u => !u.includes('/storage/v1/object/public/'))
check('nothing else tried to leave the machine', !leaks.length, [...new Set(leaks)].join().slice(0, 300))
check('no page errors', all.every(x => !x.errors.length), [...new Set(all.flatMap(x => x.errors))].join().slice(0, 300))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
