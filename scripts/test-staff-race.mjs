// /staff: (1) a late clock_code_create answer for someone who already left must not touch the next person's screen,
// (2) a save held past the 180 s idle limit must tell the person, not drop back to the list in silence,
// (3) a leave request that finishes after the person left must not open anyone's dashboard,
// (4) a PIN check has a time limit, (5) requests of a person who left are cancelled, (6) the dashboard goes idle.
// (3) and (6) need a real face check: set FACE_CAM (an mjpeg of one face blinking) and FACE_JSON ({ open: { d: [128] } },
// that face's descriptor); without them those cases are skipped and the run says so.
// App: next dev with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 ; every Supabase call is answered here,
// anything else off localhost is aborted and counted as a leak.
// Run (needs Google Chrome):
//   NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub npx next dev -p 3150
//   node scripts/test-staff-race.mjs [http://localhost:3150] [shotsDir]
// Never point the app at the real project for this: the stub URL means a request the test misses fails instead.
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
const APP = process.argv[2] ?? 'http://localhost:3150'
const SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const STUB = 'stub.localhost:54999'
const A = { id: 'aaaaaaaa-0000-0000-0000-00000000000a', name: 'Noi', name_th: 'น้อย', avatar_url: null, scheduled_start_time: null, face_descriptor: Array(128).fill(0.01) }
const B = { id: 'bbbbbbbb-0000-0000-0000-00000000000b', name: 'Kham', name_th: 'คำ', avatar_url: null, scheduled_start_time: null, face_descriptor: Array(128).fill(0.02) }
const USER = { id: 'ce000000-0000-0000-0000-00000000000c', aud: 'authenticated', role: 'authenticated', email: 'cashier@x.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const SESSION = { access_token: 'x.eyJzdWIiOiJjZSJ9.x', token_type: 'bearer', expires_in: 36000, expires_at: 2000000000, refresh_token: 'r', user: USER }

const FACE = process.env.FACE_CAM && process.env.FACE_JSON ? JSON.parse(readFileSync(process.env.FACE_JSON, 'utf8')).open.d : null

let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const leaks = [], stubbed = [], errors = [], aborted = []
const OK_CODE = { success: true, id: 'c0de0000-0000-0000-0000-000000000001', code: 'k', photo_path: 'p/x.jpg', token: 't', seconds_left: 120 }

// hold: request paths whose answers wait for the test (held[], in order); everything else is answered at once
async function open(browser, size, { clock = false, hold = ['/rest/v1/rpc/clock_code_create'], face = null, brokenCamera = false } = {}) {
  const c = await browser.newContext({ viewport: size, serviceWorkers: 'block', isMobile: size.width < 500, hasTouch: size.width < 500, deviceScaleFactor: size.width < 500 ? 2 : 1,
    permissions: ['geolocation'], geolocation: { latitude: 14.8228, longitude: 106.8113, accuracy: 12 } })
  const held = []
  if (face) {
    // the sample face blinks to about 0.30; only the test's copy of the limit changes (as in the earlier QR run)
    await c.route('**/_next/static/chunks/**', async r => {
      const a = await r.fetch(); const s = await a.text()
      await r.fulfill({ response: a, body: s.replace('EYES_CLOSED_EAR = 0.25', 'EYES_CLOSED_EAR = 0.335') })
    })
  }
  await c.route(u => u.hostname !== 'localhost', async r => {
    const u = new URL(r.request().url())
    // analytics is dropped too, but it is not a Supabase request
    if (u.host !== STUB) { if (u.hostname !== 'www.googletagmanager.com') leaks.push(u.href); return r.abort() }
    stubbed.push(u.pathname)
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (u.pathname === '/auth/v1/user') return json(USER)
    if (hold.some(h => u.pathname.startsWith(h))) return new Promise(done => held.push(answer => done((answer ? json(answer.body, answer.status) : r.abort()).catch(() => {}))))
    if (u.pathname === '/rest/v1/rpc/get_kiosk_staff') return json([face ? { ...A, face_descriptor: face } : A, B])
    if (u.pathname === '/rest/v1/rpc/get_staff_today_status') return json([])
    if (u.pathname === '/rest/v1/rpc/verify_staff_pin') return json({ ok: true, locked_seconds: 0 })
    if (u.pathname === '/rest/v1/rpc/clock_code_create') return json(OK_CODE)
    if (u.pathname.startsWith('/storage/v1/object/')) return json({ Key: 'x', Id: 'x' })
    if (u.pathname === '/rest/v1/rpc/clock_code_submit') return json({ result: 'ok', action: 'in', time: new Date().toISOString(), distance_m: 20, hours_worked: null })
    if (u.pathname === '/rest/v1/leave_requests') return r.fulfill({ status: 201, body: '' })
    return json([])
  })
  c.on('page', p => {
    p.on('pageerror', e => errors.push(String(e)))
    p.on('requestfailed', q => { if (q.url().includes(STUB)) aborted.push(new URL(q.url()).pathname) })
  })
  const p = await c.newPage()
  if (clock) await p.clock.install()
  if (brokenCamera) await p.addInitScript(() => { navigator.mediaDevices.enumerateDevices = () => Promise.reject(new DOMException('test', 'AbortError')) })
  await p.addInitScript(s => localStorage.setItem('alan_pos_session', s), JSON.stringify(SESSION))
  await p.goto(APP + '/staff', { timeout: 120000 })
  await p.getByText('เลือกชื่อพนักงาน').waitFor({ timeout: 60000 })
  await p.getByText('Noi').first().waitFor()
  return { c, p, held }
}
const typePin = async (p, code) => { for (const d of code) await p.getByRole('button', { name: d, exact: true }).click() }
const pick = (p, s) => p.getByRole('button', { name: new RegExp(s.name) }).click()
const filledDots = p => p.evaluate(() => [...document.querySelectorAll('div')].filter(d => d.style.width === '16px' && d.style.height === '16px' && d.style.borderRadius === '50%' && d.style.backgroundColor === 'var(--site-river)').length)
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)) } return false }
const settle = () => new Promise(r => setTimeout(r, 800))
const text = async p => (await p.locator('body').innerText()).replace(/\s+/g, ' ')
// A through the face check to the action screen (location found)
async function toAction(p) {
  await pick(p, A); await typePin(p, '1234')
  for (let i = 0; i < 6; i++) {
    const r = await Promise.race([
      p.getByRole('button', { name: /✓ เข้างาน/ }).waitFor({ timeout: 60000 }).then(() => 'action'),
      p.getByText('ใบหน้าไม่ตรง').waitFor({ timeout: 60000 }).then(() => 'retry'),
    ]).catch(() => 'none')
    if (r === 'action') break
    if (r !== 'retry') throw new Error('face check did not finish: ' + (await text(p)).slice(-300))
    await p.getByRole('button', { name: 'ลองใหม่' }).click()
  }
  await p.getByText('ได้ตำแหน่งแล้ว').waitFor({ timeout: 30000 })
}
// ... and the clock-in, to the dashboard
async function toDashboard(p) {
  await toAction(p)
  await p.getByRole('button', { name: /✓ เข้างาน/ }).click()
  await p.getByRole('button', { name: /ขอลา/ }).waitFor({ timeout: 30000 }).catch(async () => { throw new Error('no dashboard after clock-in: ' + (await text(p)).slice(-300)) })
}

const nocam = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=0'] })
const cam = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const faceCam = FACE && await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.env.FACE_CAM}`] })
const PC = { width: 1366, height: 768 }, PH = { width: 390, height: 844 }

// probe: the page loaded its list from the stub and nothing went anywhere else
{
  const { c } = await open(nocam, PC)
  check('probe: staff list came from the stub', stubbed.includes('/rest/v1/rpc/get_kiosk_staff'))
  check('probe: no request left localhost / the stub', leaks.length === 0, leaks.join(' '))
  await c.close()
  if (bad) { console.log('probe failed: start the app with the stub URL (see the top of this file)'); process.exit(1) }
}

// 1. the first person leaves while their code is being made, the next one starts typing, then the late answer locks
for (const [name, late] of [
  ['PIN_WRONG with a lock', { body: { success: false, error: 'PIN_WRONG', locked_seconds: 60 } }],
  ['PIN_LOCKED error', { status: 400, body: { code: 'P0001', message: 'PIN_LOCKED', details: '60', hint: null } }],
]) {
  const { c, p, held } = await open(nocam, PC)
  const abortedBefore = aborted.filter(x => x === '/rest/v1/rpc/clock_code_create').length
  await pick(p, A); await typePin(p, '1234')
  check(`[${name}] code request for A is waiting`, await until(() => held.length === 1))
  await p.getByRole('button', { name: '← กลับ' }).click()
  check(`[${name}] A's code request cancelled on leaving`, await until(() => aborted.filter(x => x === '/rest/v1/rpc/clock_code_create').length > abortedBefore), aborted.join(' '))
  await pick(p, B); await typePin(p, '56')
  held.shift()(late); await settle()
  const dots = await filledDots(p)
  const locked = await p.getByText('ใส่ PIN ผิดหลายครั้ง').count()
  check(`[${name}] B keeps the 2 digits typed`, dots === 2, `filled dots=${dots}`)
  // passes on the old code too (the lock was stored for A): kept only as a guard
  check(`[${name}] no lock box on B's screen`, locked === 0)
  check(`[${name}] still B's PIN screen`, await p.getByText('Kham · คำ').count() > 0)
  await c.close()
}
// 1b. the late answer arrives while the list is on screen: the list must stay
{
  const { c, p, held } = await open(nocam, PC)
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  await p.getByRole('button', { name: '← กลับ' }).click()
  held.shift()({ body: { success: false, error: 'PIN_WRONG', locked_seconds: 60 } }); await settle()
  check('[list] the list is still on screen', await p.getByText('เลือกชื่อพนักงาน').count() > 0)
  check('[list] screen not blank', (await p.locator('body').innerText()).includes('Noi'))
  await c.close()
}

// 2. "use phone instead" while the code takes more than 180 s: a message, not a silent return to the list
for (const [size, tag] of [[PC, '1366'], [PH, '390']]) {
  const { c, p, held } = await open(cam, size, { clock: true })
  await pick(p, A); await typePin(p, '1234')
  await p.getByRole('button', { name: 'ใช้มือถือยืนยันแทน' }).waitFor({ timeout: 30000 })
  await p.getByRole('button', { name: 'ใช้มือถือยืนยันแทน' }).click()
  check(`[timeout ${tag}] code request is waiting`, await until(() => held.length === 1))
  await p.clock.fastForward('03:01'); await settle()
  const body = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
  check(`[timeout ${tag}] tells the person the save got no answer`, /ไม่ได้รับคำตอบ/.test(body) && /ยังไม่ได้ลงเวลา ให้ลองใหม่/.test(body), body.slice(0, 200))
  check(`[timeout ${tag}] says what to do next`, /ลองใหม่/.test(body) && /แจ้งผู้จัดการ/.test(body))
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`[timeout ${tag}] no sideways scroll`, overflow <= 0, `overflow=${overflow}`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/timeout-${tag}.png` })
  // the answer that finally comes must not change the screen or bring the PIN back
  held.shift()({ body: { success: true, id: 'c0de0000-0000-0000-0000-000000000001', token: 't', seconds_left: 120 } }); await settle()
  const after = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
  check(`[timeout ${tag}] late answer ignored (no QR)`, /ไม่ได้รับคำตอบ/.test(after) && !(await p.locator('svg[role=img]').count()))
  await c.close()
}

// 2b. a device without a camera makes the code from the PIN screen: the same limit applies there
{
  const { c, p, held } = await open(nocam, PC, { clock: true })
  await pick(p, A); await typePin(p, '1234')
  check('[timeout no-camera] code request is waiting', await until(() => held.length === 1))
  await p.clock.fastForward('03:01'); await settle()
  const body = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
  check('[timeout no-camera] message shown', /ไม่ได้รับคำตอบ/.test(body), body.slice(0, 200))
  check('[timeout no-camera] PIN dots cleared', await filledDots(p) === 0)
  held.shift()({ body: { success: false, error: 'PIN_WRONG', locked_seconds: 60 } }); await settle()
  check('[timeout no-camera] late lock answer ignored', /ไม่ได้รับคำตอบ/.test((await p.locator('body').innerText()).replace(/\s+/g, ' ')))
  await c.close()
}
// 2c. a retry pressed on the result screen: its own 60 s countdown must not drop the save silently
{
  const { c, p, held } = await open(nocam, PC, { clock: true })
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  held.shift()({ status: 500, body: { code: 'XX000', message: 'boom', details: null, hint: null } })
  await p.getByRole('button', { name: 'เริ่มใหม่' }).waitFor({ timeout: 10000 })
  await p.getByRole('button', { name: 'เริ่มใหม่' }).click()
  check('[retry] second code request is waiting', await until(() => held.length === 1))
  await p.clock.fastForward('01:05'); await settle()
  check('[retry] still waiting after the 60 s countdown, not back on the list', await p.getByText('เลือกชื่อพนักงาน').count() === 0 && await p.getByText('กำลังสร้าง QR').count() > 0)
  await p.clock.fastForward('02:00'); await settle()
  check('[retry] message after 3 minutes', /ไม่ได้รับคำตอบ/.test((await p.locator('body').innerText()).replace(/\s+/g, ' ')))
  held.shift()?.(null)
  await c.close()
}
// 2d. the retry answers after the result's 60 s ran out but in time: a fresh result, not the list
{
  const { c, p, held } = await open(nocam, PC, { clock: true })
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  held.shift()({ status: 500, body: { code: 'XX000', message: 'boom', details: null, hint: null } })
  await p.getByRole('button', { name: 'เริ่มใหม่' }).click()
  await until(() => held.length === 1)
  await p.clock.fastForward('01:10'); await settle()
  held.shift()({ status: 500, body: { code: 'XX000', message: 'boom2', details: null, hint: null } }); await settle()
  check('[late retry] new result shown', /boom2/.test(await p.locator('body').innerText()))
  await p.clock.fastForward('00:30'); await settle()
  check('[late retry] its own countdown starts fresh (still there 30 s later)', /boom2/.test(await p.locator('body').innerText()))
  await c.close()
}
// 3. no regression: a lock answer for the person still on screen still shows the lock box
{
  const { c, p, held } = await open(nocam, PC)
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  held.shift()({ body: { success: false, error: 'PIN_WRONG', locked_seconds: 60 } }); await settle()
  check('[same person] lock box shown', await p.getByText('ใส่ PIN ผิดหลายครั้ง').count() > 0)
  await c.close()
}
// 4. no regression: an answer in time still shows the QR
{
  const { c, p, held } = await open(nocam, PC)
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  held.shift()({ body: { success: true, id: 'c0de0000-0000-0000-0000-000000000001', token: 't', seconds_left: 120 } }); await settle()
  check('[in time] QR shown', await p.locator('svg[role=img]').count() > 0)
  await c.close()
}

// 4. PIN check held: a time limit, the request cancelled, the screen stays usable
{
  const { c, p, held } = await open(nocam, PC, { clock: true, hold: ['/rest/v1/rpc/verify_staff_pin'] })
  const before = aborted.length
  await pick(p, A); await typePin(p, '1234')
  check('[pin check] request is waiting', await until(() => held.length === 1))
  await p.clock.fastForward('00:21'); await settle()
  const body = await text(p)
  check('[pin check] tells the person', /ตรวจ PIN ไม่ทันเวลา/.test(body) && /แจ้งผู้จัดการ/.test(body) && !/AbortError/.test(body), body.slice(0, 200))
  check('[pin check] PIN cleared, still on the PIN screen', await filledDots(p) === 0 && /กรอก PIN ของคุณ/.test(body))
  check('[pin check] request cancelled', await until(() => aborted.slice(before).includes('/rest/v1/rpc/verify_staff_pin')), aborted.slice(before).join(' '))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pin-check-1366.png` })
  held.shift()({ body: { ok: true, locked_seconds: 0 } }); await settle()
  check('[pin check] a late answer changes nothing', /ตรวจ PIN ไม่ทันเวลา/.test(await text(p)))
  await p.getByRole('button', { name: '1', exact: true }).click({ timeout: 3000 }).catch(() => {})
  check('[pin check] typing again clears the message', !/ตรวจ PIN ไม่ทันเวลา/.test(await text(p)) && await filledDots(p) === 1)
  await c.close()
}
{
  const { c, p } = await open(nocam, PH, { clock: true, hold: ['/rest/v1/rpc/verify_staff_pin'] })
  await pick(p, A); await typePin(p, '1234')
  await p.clock.fastForward('00:21'); await settle()
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('[pin check 390] message shown, no sideways scroll', /ตรวจ PIN ไม่ทันเวลา/.test(await text(p)) && overflow <= 0, `overflow=${overflow}`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pin-check-390.png` })
  await c.close()
}
// 5. save timeout cancels the request it gave up on
{
  const { c, p, held } = await open(nocam, PC, { clock: true })
  const before = aborted.length
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  await p.clock.fastForward('02:00'); await p.mouse.click(5, 300)
  await p.clock.fastForward('01:01'); await settle()
  check('[save timeout] a touch does not extend the save limit', /ไม่ได้รับคำตอบ/.test(await text(p)))
  check('[save timeout] code request cancelled', await until(() => aborted.slice(before).includes('/rest/v1/rpc/clock_code_create')), aborted.slice(before).join(' '))
  await c.close()
}
// 5b. the QR screen still holds the PIN: it goes back at 180 s even if someone keeps touching the screen
{
  const { c, p, held } = await open(nocam, PC, { clock: true })
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1)
  held.shift()({ body: OK_CODE })
  await p.locator('svg[role=img]').waitFor({ timeout: 10000 })
  await p.clock.fastForward('02:00'); await p.mouse.click(5, 300)
  await p.clock.fastForward('01:01'); await settle()
  check('[qr idle] back on the list at 3 min despite a touch', /เลือกชื่อพนักงาน/.test(await text(p)))
  await c.close()
}
// 7. a no-camera device making its code from the PIN screen says so
{
  const { c, p, held } = await open(nocam, PH)
  await pick(p, A); await typePin(p, '1234')
  await until(() => held.length === 1); await settle()
  const body = await text(p)
  check('[qr label] says the QR is being made, not the PIN checked', /กำลังสร้าง QR/.test(body) && !/กำลังตรวจ PIN/.test(body), body.slice(0, 160))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/qr-making-390.png` })
  await c.close()
}
// 8. a device that cannot list its cameras still gets on: the phone QR, and the screen says why
{
  const { c, p } = await open(nocam, PC, { hold: [], brokenCamera: true })
  await pick(p, A); await typePin(p, '1234')
  const shown = await p.locator('svg[role=img]').waitFor({ timeout: 10000 }).then(() => true, () => false)
  check('[camera check fails] QR shown, not stuck', shown && /เครื่องนี้ไม่มีกล้อง/.test(await text(p)), (await text(p)).slice(0, 160))
  await c.close()
}
if (!FACE) console.log('SKIP leave request / dashboard cases: FACE_CAM and FACE_JSON not set')
else {
  // 3. A sends a leave request on a slow line, goes back and logs out, B starts a PIN; then A's request succeeds
  {
    const { c, p, held } = await open(faceCam, PC, { hold: ['/rest/v1/leave_requests'], face: FACE })
    await toDashboard(p)
    await p.getByRole('button', { name: /ขอลา/ }).click()
    const dates = p.locator('input[type=date]')
    await dates.nth(0).fill('2026-12-20'); await dates.nth(1).fill('2026-12-21')
    await p.getByRole('button', { name: /ยืนยันการขอลา/ }).click()
    check('[leave] request is waiting', await until(() => held.length === 1))
    await p.getByRole('button', { name: '← กลับ' }).click()
    await p.getByRole('button', { name: '← ออกจากระบบ' }).click()
    await pick(p, B); await typePin(p, '56')
    held.shift()({ status: 201, body: '' })
    await new Promise(r => setTimeout(r, 3500))
    const body = await text(p)
    check("[leave] still B's PIN screen, no dashboard", /Kham · คำ/.test(body) && /กรอก PIN ของคุณ/.test(body) && !/ขอลา/.test(body), body.slice(0, 160))
    check('[leave] B keeps the 2 digits', await filledDots(p) === 2)
    await c.close()
  }
  // 3b. no regression: a leave request answered in time still goes back to the dashboard
  {
    const { c, p, held } = await open(faceCam, PC, { hold: ['/rest/v1/leave_requests'], face: FACE })
    await toDashboard(p)
    await p.getByRole('button', { name: /ขอลา/ }).click()
    const dates = p.locator('input[type=date]')
    await dates.nth(0).fill('2026-12-20'); await dates.nth(1).fill('2026-12-21')
    await p.getByRole('button', { name: /ยืนยันการขอลา/ }).click()
    await until(() => held.length === 1)
    held.shift()({ status: 201, body: '' })
    check('[leave in time] success shown', await until(async () => /ส่งคำขอลาสำเร็จ/.test(await text(p))))
    check('[leave in time] back on the dashboard', await until(async () => /ออนดิวตี้/.test(await text(p)) && !/ส่งคำขอลาสำเร็จ/.test(await text(p)), 6000))
    await c.close()
  }
  // 9. a leave request with no answer: a time limit and a message, the button usable again
  for (const [size, tag] of [[PC, '1366'], [PH, '390']]) {
    const { c, p, held } = await open(faceCam, size, { hold: ['/rest/v1/leave_requests'], face: FACE })
    await toDashboard(p)
    await p.clock.install()
    await p.getByRole('button', { name: /ขอลา/ }).click()
    const dates = p.locator('input[type=date]')
    await dates.nth(0).fill('2026-12-20'); await dates.nth(1).fill('2026-12-21')
    await p.getByRole('button', { name: /ยืนยันการขอลา/ }).click()
    await until(() => held.length === 1)
    await p.clock.fastForward('00:31'); await settle()
    const body = await text(p)
    check(`[leave slow ${tag}] message shown`, /ส่งคำขอลาไม่ทันเวลา/.test(body) && /แจ้งผู้จัดการ/.test(body), body.slice(0, 200))
    check(`[leave slow ${tag}] send button usable again`, await p.getByRole('button', { name: /ยืนยันการขอลา/ }).isEnabled({ timeout: 2000 }).catch(() => false))
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`[leave slow ${tag}] no sideways scroll`, overflow <= 0, `overflow=${overflow}`)
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/leave-slow-${tag}.png`, fullPage: true })
    await c.close()
  }
  // 10. a save that times out says "not clocked in" while only the photo was going, "unknown" once the send went out
  for (const [hold, tag, expect] of [['/storage/v1/object/', 'during upload', b => /รอเกิน 3 นาทีแล้ว ยังไม่ได้ลงเวลา/.test(b) && !/ยังไม่รู้/.test(b)], ['/rest/v1/rpc/clock_code_submit', 'after send', b => /ยังไม่รู้ว่าบันทึกเวลาสำเร็จหรือไม่/.test(b)]]) {
    const { c, p, held } = await open(faceCam, PC, { hold: [hold], face: FACE })
    await toAction(p)
    await p.clock.install()
    await p.getByRole('button', { name: /✓ เข้างาน/ }).click()
    await until(() => held.length === 1)
    await p.clock.fastForward('03:01'); await settle()
    const body = await text(p)
    check(`[save timeout ${tag}] right message`, expect(body) && !/AbortError/.test(body), body.slice(0, 220))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/save-timeout-${tag.replace(' ', '-')}-1366.png` })
    await c.close()
  }
  // 10b. the send went out but its answer was lost; a second try then hangs: the time may already be recorded
  {
    const { c, p, held } = await open(faceCam, PC, { hold: ['/rest/v1/rpc/clock_code_create', '/rest/v1/rpc/clock_code_submit'], face: FACE })
    await toAction(p)
    await p.clock.install()
    await p.getByRole('button', { name: /✓ เข้างาน/ }).click()
    await until(() => held.length === 1); held.shift()({ body: OK_CODE })
    await until(() => held.length === 1); held.shift()(null)
    await p.getByText('บันทึกเวลาไม่สำเร็จ').waitFor({ timeout: 10000 })
    await p.getByRole('button', { name: /✓ เข้างาน/ }).click()
    await until(() => held.length === 1)
    await p.clock.fastForward('03:01'); await settle()
    const body = await text(p)
    check('[lost answer then hang] says the outcome is unknown, not "not clocked in"', /ยังไม่รู้ว่าบันทึกเวลาสำเร็จหรือไม่/.test(body), body.slice(0, 220))
    await c.close()
  }
  // 6. the dashboard goes back to the list when nobody touches it; a touch restarts the wait
  {
    // the fake clock goes in on the dashboard (the face check runs on real time); a touch then starts the wait under it
    const { c, p } = await open(faceCam, PC, { hold: [], face: FACE })
    await toDashboard(p)
    await p.clock.install(); await p.mouse.click(5, 300)
    await p.clock.fastForward('02:00'); await settle()
    await p.mouse.click(5, 300)
    await p.clock.fastForward('02:00'); await settle()
    check('[dashboard idle] a touch kept it open', /ออนดิวตี้/.test(await text(p)))
    await p.clock.fastForward('01:01'); await settle()
    check('[dashboard idle] back on the list after 3 min untouched', /เลือกชื่อพนักงาน/.test(await text(p)))
    await c.close()
  }
}

check('no request left localhost / the stub (whole run)', leaks.length === 0, leaks.join(' '))
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await nocam.close(); await cam.close(); if (faceCam) await faceCam.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
