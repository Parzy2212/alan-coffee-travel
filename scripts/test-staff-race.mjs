// /staff: (1) a late clock_code_create answer for someone who already left must not touch the next person's screen,
// (2) a save held past the 180 s idle limit must tell the person, not drop back to the list in silence.
// App: next dev with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 ; every Supabase call is answered here,
// anything else off localhost is aborted and counted as a leak.
// Run (needs Google Chrome):
//   NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub npx next dev -p 3150
//   node scripts/test-staff-race.mjs [http://localhost:3150] [shotsDir]
// Never point the app at the real project for this: the stub URL means a request the test misses fails instead.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const APP = process.argv[2] ?? 'http://localhost:3150'
const SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const STUB = 'stub.localhost:54999'
const A = { id: 'aaaaaaaa-0000-0000-0000-00000000000a', name: 'Noi', name_th: 'น้อย', avatar_url: null, scheduled_start_time: null, face_descriptor: Array(128).fill(0.01) }
const B = { id: 'bbbbbbbb-0000-0000-0000-00000000000b', name: 'Kham', name_th: 'คำ', avatar_url: null, scheduled_start_time: null, face_descriptor: Array(128).fill(0.02) }
const USER = { id: 'ce000000-0000-0000-0000-00000000000c', aud: 'authenticated', role: 'authenticated', email: 'cashier@x.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const SESSION = { access_token: 'x.eyJzdWIiOiJjZSJ9.x', token_type: 'bearer', expires_in: 36000, expires_at: 2000000000, refresh_token: 'r', user: USER }

let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const leaks = [], stubbed = [], errors = []

async function open(browser, size, { clock = false } = {}) {
  const c = await browser.newContext({ viewport: size, serviceWorkers: 'block', isMobile: size.width < 500, hasTouch: size.width < 500, deviceScaleFactor: size.width < 500 ? 2 : 1 })
  const held = []  // pending clock_code_create answers, released by the test
  await c.route(u => u.hostname !== 'localhost', async r => {
    const u = new URL(r.request().url())
    // analytics is dropped too, but it is not a Supabase request
    if (u.host !== STUB) { if (u.hostname !== 'www.googletagmanager.com') leaks.push(u.href); return r.abort() }
    stubbed.push(u.pathname)
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (u.pathname === '/auth/v1/user') return json(USER)
    if (u.pathname === '/rest/v1/rpc/get_kiosk_staff') return json([A, B])
    if (u.pathname === '/rest/v1/rpc/get_staff_today_status') return json([])
    if (u.pathname === '/rest/v1/rpc/verify_staff_pin') return json({ ok: true, locked_seconds: 0 })
    if (u.pathname === '/rest/v1/rpc/clock_code_create') return new Promise(done => held.push(answer => done(answer ? json(answer.body, answer.status) : r.abort())))
    return json([])
  })
  c.on('page', p => p.on('pageerror', e => errors.push(String(e))))
  const p = await c.newPage()
  if (clock) await p.clock.install()
  await p.addInitScript(s => localStorage.setItem('alan_pos_session', s), JSON.stringify(SESSION))
  await p.goto(APP + '/staff')
  await p.getByText('เลือกชื่อพนักงาน').waitFor({ timeout: 60000 })
  await p.getByText('Noi').first().waitFor()
  return { c, p, held }
}
const typePin = async (p, code) => { for (const d of code) await p.getByRole('button', { name: d, exact: true }).click() }
const pick = (p, s) => p.getByRole('button', { name: new RegExp(s.name) }).click()
const goldDots = p => p.evaluate(() => [...document.querySelectorAll('div')].filter(d => d.style.width === '16px' && d.style.height === '16px' && d.style.borderRadius === '50%' && d.style.backgroundColor === 'rgb(201, 168, 76)').length)
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)) } return false }
const settle = () => new Promise(r => setTimeout(r, 800))

const nocam = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=0'] })
const cam = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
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
  await pick(p, A); await typePin(p, '1234')
  check(`[${name}] code request for A is waiting`, await until(() => held.length === 1))
  await p.getByRole('button', { name: '← กลับ' }).click()
  await pick(p, B); await typePin(p, '56')
  held.shift()(late); await settle()
  const dots = await goldDots(p)
  const locked = await p.getByText('ใส่ PIN ผิดหลายครั้ง').count()
  check(`[${name}] B keeps the 2 digits typed`, dots === 2, `gold dots=${dots}`)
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
  check('[timeout no-camera] PIN dots cleared', await goldDots(p) === 0)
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

check('no request left localhost / the stub (whole run)', leaks.length === 0, leaks.join(' '))
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await nocam.close(); await cam.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
