// Clocking out without internet must not end at the PIN screen: the PIN needs the internet, so the till would be locked.
// Stub only, see pos-look-stub.mjs.
//   node scripts/test-fault-1.mjs [http://localhost:3191] [screenshot folder] [new | classic: only this look, to run both side by side]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3191', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !extra ? '' : `: ${extra}`}`); if (!ok) bad++ }
const WORDS = {
  th: { confirm: 'ยืนยัน', retry: 'ลองใหม่', leave: 'ออกโดยไม่บันทึก', cancel: 'ยกเลิก', pin: 'ลืม PIN?' },
  en: { confirm: 'Confirm', retry: 'Try again', leave: 'Leave without saving', cancel: 'Cancel', pin: 'Forgot your PIN?' },
  lo: { confirm: 'ຢືນຢັນ', retry: 'ລອງໃໝ່', leave: 'ອອກໂດຍບໍ່ບັນທຶກ', cancel: 'ຍົກເລີກ', pin: 'ລືມ PIN?' },
}
const CAKE = RECIPES[2].product_name_th
const STAFF_BUTTON = 'button[title*="พนักงานขาย"]'
const isDatabase = u => u.host === 'stub.localhost:54999'
const drop = r => r.abort()
const reply = (status, contentType, body) => r => r.fulfill({ status, contentType, body, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
const browser = await launch()

// four at a time: more of them starve each other on a busy computer
const cases = []
const run = (...c) => { if (!process.argv[4] || process.argv[4] === c[0]) cases.push(c) }
async function runCase(look, name, steps, opts = {}) {
  const w = WORDS[opts.lang ?? 'th'], label = `${look} ${name}`
  let x
  try {
    x = await openPos(browser, APP, { look, ...opts })
    // only the buttons of the clock-out: the warning "menu not loaded" has a "try again" of its own
    const p = x.page, part = p.locator(look === 'new' ? '[role=dialog]' : 'header')
    const b = n => (n === w.pin ? p : part).getByRole('button', { name: n, exact: true })
    const u = {
      b, w,
      cut: async () => { await x.context.route(isDatabase, drop); await x.context.setOffline(true) },
      back: async () => { await x.context.setOffline(false); await x.context.unroute(isDatabase, drop) },
      ask: async () => {
        if (look === 'new') await p.locator('header button[aria-haspopup]').last().click()
        await p.locator(STAFF_BUTTON).filter({ visible: true }).first().click()
        await b(w.confirm).waitFor()
      },
      // the answer to a clock-out that did not work
      failed: () => b(w.retry).waitFor({ timeout: 15000 }),
      pin: () => b(w.pin).isVisible(),
      // presses "leave without saving" when it is offered; true = the PIN screen did not come
      stays: async (press = l => l.click()) => {
        if (await b(w.leave).isVisible()) await press(b(w.leave))
        for (let i = 0; i < 28; i++) {
          if (await u.pin()) return false
          if (i > 3 && await b(w.retry).isVisible() && !await b(w.leave).isVisible()) return true
          await p.waitForTimeout(500)
        }
        return false
      },
      // the menu can be pressed and the bill gets its line
      sells: async () => {
        // the classic look has the strip "You're offline" over its top bar; staff close it with its own button
        if (look === 'classic') await p.getByTitle('Dismiss for this session').click()
        await b(w.cancel).click()
        if (look === 'new') await p.keyboard.press('Escape') // the drawer behind the question
        // its price, not its name: the bill of the classic look has the English name
        const price = p.getByText('28,000'), before = await price.count()
        await p.getByText(CAKE).first().click(); await p.waitForTimeout(700)
        return await price.count() > before
      },
      shot: n => SHOTS && p.screenshot({ path: `${SHOTS}/${look}-${n}.png` }),
    }
    await steps(u, x, p)
    check(`${label}: finished`, !x.errors.length, x.errors.join().slice(0, 300))
  } catch (e) { check(`${label}: finished`, false, String(e).slice(0, 900).replace(/\s+/g, ' ')) }
  await x?.context.close()
}

for (const look of ['new', 'classic']) {
  const ok = (name, good, extra) => check(`${look} ${name}`, good, extra)
  run(look, 'with internet', async (u, x) => {
    await u.ask(); await u.b(u.w.confirm).click(); await u.b(u.w.pin).waitFor()
    ok('with internet: the clock-out is saved and the PIN screen opens', x.state.rpc.some(r => r.fn === 'pos_shift_end'))
  })
  run(look, 'no internet', async u => {
    await u.cut(); await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.shot('no-internet')
    const stays = await u.stays(); ok('no internet: does not lock the till', stays)
    if (stays) ok('no internet: a sale can still be started', await u.sells()); await u.shot('no-internet-after')
  })
  run(look, 'server down', async (u, x) => {
    x.state.down = true; await u.ask(); await u.b(u.w.confirm).click(); await u.failed()
    ok('server down: does not lock the till', await u.stays())
  })
  run(look, 'no answer', async (u, x) => {
    x.state.hang.pos_shift_end = true; x.state.hold.employee_shifts = new Promise(() => {})
    await u.ask(); await u.b(u.w.confirm).click(); await u.failed()
    ok('no answer within 10 s: does not lock the till', await u.stays())
  })
  run(look, 'only the saving hangs', async (u, x) => {
    x.state.hang.pos_shift_end = true; await u.ask(); await u.b(u.w.confirm).click(); await u.failed()
    await u.b(u.w.leave).click(); await u.b(u.w.pin).waitFor()
    ok('only the saving hangs: the next person can still take over', true)
  })
  // something answers, but the PIN screen would not work
  for (const [name, answer] of [['server broken (500)', reply(500, 'application/json', '{"message":"broken"}')], ['Wi-Fi with a login page', reply(200, 'text/html', '<html><body>Sign in to the Wi-Fi</body></html>')]]) run(look, name, async (u, x) => {
    await x.context.route(isDatabase, answer); await u.ask(); await u.b(u.w.confirm).click(); await u.failed()
    ok(`${name}: does not lock the till`, await u.stays())
  })
  run(look, 'no internet, then refused', async (u, x) => {
    await u.cut(); await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.back()
    x.state.refuse = { pos_shift_end: 'TEST' }; await u.b(u.w.retry).click(); await u.b(u.w.leave).click(); await u.b(u.w.pin).waitFor()
    ok('no internet, then refused: leaving without saving is offered again', true)
  })
  run(look, 'refused, then no internet', async (u, x) => {
    x.state.refuse = { pos_shift_end: 'TEST' }; await u.ask(); await u.b(u.w.confirm).click(); await u.b(u.w.leave).waitFor(); await u.shot('refused')
    await u.cut(); ok('refused, then the internet drops: does not lock the till', await u.stays()); await u.shot('refused-then-cut')
  })
  run(look, 'refused with internet', async (u, x) => {
    x.state.refuse = { pos_shift_end: 'TEST' }; await u.ask(); await u.b(u.w.confirm).click(); await u.b(u.w.leave).click(); await u.b(u.w.pin).waitFor()
    ok('refused with internet: leaving without saving still works', true)
  })
  run(look, 'internet back', async (u, x, p) => {
    await u.cut(); await u.ask(); await u.b(u.w.confirm).click(); await u.failed()
    // gone long enough for the strip "You're offline"; its green follow-up may not stay over the button
    if (look === 'classic') await p.getByTitle('Dismiss for this session').waitFor()
    await u.back(); await u.b(u.w.retry).click(); await u.b(u.w.pin).waitFor()
    ok('internet back: trying again saves the clock-out', x.state.rpc.some(r => r.fn === 'pos_shift_end'))
  })
  run(look, 'pressed twice', async (u, x) => {
    x.state.refuse = { pos_shift_end: 'TEST' }; await u.ask(); await u.b(u.w.confirm).dblclick(); await u.b(u.w.leave).waitFor()
    await u.cut(); ok('pressed twice: does not lock the till', await u.stays(l => l.dblclick()))
  })
  // the page itself still loads here, so that what is seen is the till and not the browser's own error page
  for (const [name, go] of [['reload', p => p.reload()], ['another page and back', async p => { await p.goto(`${APP}/icons/icon-192x192.png`); await p.goBack() }]]) run(look, name, async (u, x, p) => {
    x.state.down = true; await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.stays(); await go(p)
    // the new look has the name in its drawer; under a PIN screen the drawer cannot be opened
    if (look === 'new') await p.locator('header button[aria-haspopup]').last().click({ timeout: 20000 })
    await p.locator(STAFF_BUTTON).or(u.b(u.w.pin)).filter({ visible: true }).first().waitFor({ timeout: 20000 }); await p.waitForTimeout(500)
    ok(`${name}: the person is still at work`, !await u.pin())
  })
  run(look, 'cancel while waiting', async (u, x, p) => {
    let answer; x.state.hold.pos_shift_end = new Promise(r => { answer = r })
    await u.ask(); await u.b(u.w.confirm).click(); await p.waitForTimeout(300)
    const pressed = await u.b(u.w.cancel).isEnabled()
    if (pressed) await u.b(u.w.cancel).click()
    answer(); await p.waitForTimeout(1500)
    ok('cancel while waiting: nobody is thrown out after cancelling', !(pressed && await u.pin()))
  })
  run(look, 'menu not loaded either', async (u, x, p) => {
    x.state.down = true; await p.reload(); await p.getByText(CAKE).first().waitFor({ timeout: 20000 })
    await p.getByRole('alert').getByRole('button', { name: u.w.retry, exact: true }).first().waitFor({ timeout: 15000 })
    await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.shot('menu-not-loaded')
    ok('menu not loaded either: does not lock the till', await u.stays())
  })
  run(look, 'no shift number', async (u, _x, p) => {
    await p.evaluate(() => { const k = 'alan_active_employee', e = JSON.parse(localStorage.getItem(k)); e.shiftId = ''; localStorage.setItem(k, JSON.stringify(e)) })
    await p.reload(); await p.getByText(CAKE).first().waitFor({ timeout: 20000 })
    await u.cut(); await u.ask(); await u.b(u.w.confirm).click()
    ok('no shift number and no internet: does not lock the till', await u.stays())
  })
}
for (const [width, height] of [[393, 852], [768, 1024], [1024, 768]]) run('classic', `message at ${width}`, async (u, _x, p) => {
  await u.cut(); await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.shot(`message-${width}`)
  const seen = await p.locator('header [role=alert]').evaluate(e => { const r = e.getBoundingClientRect(), at = y => e.contains(document.elementFromPoint(r.left + r.width / 2, y)); return r.left >= 0 && r.right <= innerWidth && at(r.top + 4) && at(r.bottom - 4) })
  check(`classic message at ${width}: can be read in full`, seen)
}, { size: { width, height }, touch: false })
for (const lang of ['th', 'lo', 'en']) run('new', `phone ${lang}`, async (u, _x, p) => {
  await u.cut(); await u.ask(); await u.b(u.w.confirm).click(); await u.failed(); await u.shot(`phone-${lang}`)
  const wrong = await p.getByRole('dialog').last().evaluate(d => [...d.querySelectorAll('button, [role=alert]')].filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || (e.tagName === 'BUTTON' && r.height < 44) }).map(e => e.textContent || e.ariaLabel))
  check(`new phone ${lang}: text and buttons fit the screen`, !wrong.length, wrong.join(' | '))
  check(`new phone ${lang}: does not lock the till`, await u.stays())
}, { size: { width: 390, height: 844 }, touch: true, lang })
await Promise.all([1, 2, 3, 4].map(async () => { while (cases.length) await runCase(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
