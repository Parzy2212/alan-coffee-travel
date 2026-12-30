// Slow internet is not "no internet": the offline strip, and the bills waiting on the device, when the POS asks /api/ping
// and the answer is slow, missing or broken, and when the device really loses its connection.
// Needs a production build with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999.   node scripts/test-pos-slow-net.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { launch, openPos } from './pos-look-stub.mjs'

const TARGET = new URL(process.argv[2] ?? 'http://localhost:3150'), SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }

// the app through a small relay that treats /api/ping as told: ok, slow (4 s), hang (no answer), broken (connection cut)
const relay = port => new Promise(done => {
  const net = { ping: 'ok', app: `http://shop.localhost:${port}` }
  net.server = createServer(async (q, r) => {
    if (q.url.startsWith('/api/ping')) {
      if (net.ping === 'hang') return
      if (net.ping === 'broken') return void r.destroy()
      if (net.ping === 'slow') await new Promise(go => setTimeout(go, 4000))
    }
    const up = request({ host: TARGET.hostname, port: TARGET.port, path: q.url, method: q.method, headers: q.headers }, a => { r.writeHead(a.statusCode, a.headers); a.pipe(r) })
    up.on('error', () => r.destroy()); q.pipe(up)
  }).listen(port, () => done(net))
})

const browser = await launch()
// the label in the bar of the new POS, or the banner of the other shop pages
// the till has it in its header, the back office right under it
const strip = p => p.locator('header [role=status], header + [role=status]', { hasText: 'ไม่มีเน็ต' }).or(p.getByText("You're offline"))
// seconds until the strip is (or is no longer) there, or null
const wait = async (p, state, seconds) => { const t = Date.now(); return strip(p).waitFor({ state, timeout: seconds * 1000 }).then(() => (Date.now() - t) / 1000, () => null) }
const sent = x => x.state.rpc.filter(r => r.fn === 'checkout_order' && r.args.p_created_at)
// a sale while the database is away stays on the device
async function waitingBill(x) {
  const p = x.page
  x.state.down = true
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click()
  await p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click(); await p.getByRole('button', { name: 'พอดี', exact: true }).click()
  await p.locator('button', { hasText: /^รับเงินแล้ว/ }).click(); await p.getByRole('button', { name: 'บิลใหม่', exact: true }).click()
  x.state.down = false
}
const goesOut = async (name, x) => { for (let i = 0; i < 40 && !sent(x).length; i++) await x.page.waitForTimeout(500); await x.page.waitForTimeout(16000) /* past the next retry */; check(`${name}: the waiting bill is sent once`, sent(x).length === 1, `${sent(x).length} sent`) }

const parts = {
  slow: async (net, n) => {
    net.ping = 'slow'; const x = await openPos(browser, net.app, { look: 'new' })
    await waitingBill(x)
    const seen = await wait(x.page, 'visible', 9)
    if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/slow.png` })
    check(`${n}: no offline strip`, seen === null, `after ${seen} s`); await goesOut(n, x)
  },
  broken: async (net, n) => {
    net.ping = 'broken'; const x = await openPos(browser, net.app, { look: 'new' })
    const seen = await wait(x.page, 'visible', 5); check(`${n}: the strip shows at once`, seen !== null)
    await waitingBill(x); net.ping = 'slow'
    const gone = await wait(x.page, 'hidden', 14); check(`${n}: gone when a slow answer comes`, gone !== null); await goesOut(n, x)
  },
  hang: async (net, n) => {
    net.ping = 'hang'; const x = await openPos(browser, net.app, { look: 'new' })
    const seen = await wait(x.page, 'visible', 14); check(`${n}: no answer at all is offline within 12 s`, seen !== null && seen <= 12, `${seen} s`)
    net.ping = 'ok'; const gone = await wait(x.page, 'hidden', 18); check(`${n}: gone when the server answers`, gone !== null)
  },
  dropped: async (net, n) => {
    const x = await openPos(browser, net.app, { look: 'new' }); await x.page.waitForTimeout(1500)
    await x.context.setOffline(true); const seen = await wait(x.page, 'visible', 8); check(`${n}: strip within 4 s`, seen !== null && seen <= 4, `${seen} s`)
    await waitingBill(x)
    await x.context.setOffline(false); const gone = await wait(x.page, 'hidden', 5); check(`${n}: gone when it is back`, gone !== null); await goesOut(n, x)
  },
  wifiOnly: async (net, n) => {
    const x = await openPos(browser, net.app, { look: 'new' }); await x.page.waitForTimeout(1500)
    net.ping = 'broken'; await x.page.evaluate(() => window.dispatchEvent(new Event('online')))
    check(`${n}: Wi-Fi back without internet shows the strip`, await wait(x.page, 'visible', 5) !== null)
  },
  overnight: async (net, n) => {
    const x = await openPos(browser, net.app, { look: 'new' }), asked = () => x.state.rpc.filter(r => r.fn === 'cash_session_state').length
    x.state.hang.cash_session_state = true; await x.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await x.page.waitForTimeout(11000); delete x.state.hang.cash_session_state; const before = asked()
    for (let i = 0; i < 36 && asked() === before; i++) await x.page.waitForTimeout(500)
    check(`${n}: the open-shift question is asked again soon after no answer`, asked() > before)
  },
  pages: async (net, n) => { // only the shop's own pages say it, and only they ask
    net.ping = 'broken'; const x = await openPos(browser, net.app, { look: 'new' }), p = x.page; let asks = 0
    p.on('request', r => { if (r.url().includes('/api/ping')) asks++ })
    for (const path of ['/cafe', '/queue', '/staff']) { await p.goto(net.app + path); check(`${n}: ${path} shows the strip`, await wait(p, 'visible', 8) !== null) }
    for (const path of ['/', '/destinations', '/food', '/contact']) { asks = 0; await p.goto(net.app + path); await p.waitForTimeout(2500); check(`${n}: ${path} does not`, !await strip(p).count() && !asks, `${asks} questions`) }
  },
  late: async (net, n) => {
    net.ping = 'hang'; const x = await openPos(browser, net.app, { look: 'new' }); net.ping = 'ok'
    await x.page.evaluate(() => window.dispatchEvent(new Event('online')))
    const seen = await wait(x.page, 'visible', 13); check(`${n}: an old question without an answer does not undo "back online"`, seen === null, `after ${seen} s`)
  },
}
await Promise.all(Object.entries(parts).map(async ([name, run], i) => {
  const net = await relay(3171 + i)
  await run(net, name).catch(e => check(`${name}: finished`, false, String(e).slice(0, 300)))
  net.server.close(); net.server.closeAllConnections()
}))
// the internet drops while the payment window covers the bar: said in that window, and again when the bill stays on the device
async function whilePaying(label, size) {
  const x = await openPos(browser, TARGET.origin, { look: 'new', size, qrNumber: '02000000' }), { page: p, state } = x
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await p.getByRole('button', { name: /^รับเงิน/ }).locator('visible=true').first().click()
  const pay = p.getByRole('dialog', { name: 'รับเงิน', exact: true }), says = pay.getByRole('status', { name: /ไม่มีเน็ต/ }).or(pay.locator('[role=status]', { hasText: 'ไม่มีเน็ต' })); await pay.waitFor()
  check(`${label}: online, nothing about the internet in the payment window`, !await says.count())
  // a device that has never loaded the accounts
  await p.keyboard.press('Escape'); await pay.waitFor({ state: 'detached' }); await p.evaluate(() => localStorage.removeItem('pos_pay_setup'))
  state.down = true; await x.context.setOffline(true); await p.getByRole('button', { name: /^รับเงิน/ }).locator('visible=true').first().click(); await pay.waitFor(); await says.waitFor({ timeout: 5000 }).catch(() => {})
  check(`${label}: payment window says no internet and that the bill is kept`, await says.count() === 1 && (await says.innerText()).includes('เก็บในเครื่องนี้'))
  await pay.getByRole('button', { name: 'โอน', exact: true }).click(); await p.waitForTimeout(500)
  check(`${label}: transfer: says it could not load, not that the shop has no account`, (await pay.innerText()).includes('โหลดบัญชีร้านไม่ได้') && !(await pay.innerText()).includes('ยังไม่ได้ใส่บัญชี'), await pay.innerText())
  await pay.getByRole('button', { name: 'QR โค้ด', exact: true }).click(); await p.waitForTimeout(300)
  check(`${label}: QR: says it could not load, not that the shop has none`, (await pay.innerText()).includes('โหลด QR ร้านไม่ได้') && !(await pay.innerText()).includes('ไม่มี QR ของร้าน'))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pay-offline-${label}.png` })
  state.down = false; await x.context.setOffline(false); await pay.getByText('02000000').waitFor({ timeout: 8000 }).catch(() => {})
  check(`${label}: internet back: the QR comes by itself, the note is gone`, await pay.getByText('02000000').count() === 1 && !await says.count())
  state.down = true; await x.context.setOffline(true); await says.waitFor({ timeout: 5000 }).catch(() => {})
  await pay.getByRole('button', { name: 'เงินสด', exact: true }).click(); await p.keyboard.type('50000'); await pay.getByRole('button', { name: /^รับเงินแล้ว/ }).click()
  const done = p.getByRole('alertdialog'); await done.waitFor(); await p.waitForTimeout(500)
  check(`${label}: sold: says the bill waits on this device`, (await done.innerText()).includes('บิลนี้เก็บในเครื่องนี้แล้ว'), await done.innerText())
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/sold-offline-${label}.png` })
  // the next sale goes through: nothing about waiting, although the earlier bill may still be on the device
  const newBill = async () => { await done.getByRole('button', { name: 'บิลใหม่' }).click(); await done.waitFor({ state: 'detached' }) }
  await newBill(); await x.context.setOffline(false); state.down = false; await p.locator('header [role=status]', { hasText: 'ไม่มีเน็ต' }).waitFor({ state: 'detached' })
  const sell = async () => { await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await p.getByRole('button', { name: /^รับเงิน/ }).locator('visible=true').first().click(); await pay.waitFor() }
  await sell(); await p.keyboard.type('50000'); await pay.getByRole('button', { name: /^รับเงินแล้ว/ }).click(); await done.waitFor()
  check(`${label}: sold online: no word about waiting`, !(await done.innerText()).includes('เก็บในเครื่องนี้'), await done.innerText()); await newBill()
  // only the settings fail, the POS itself counts as online: it still comes by itself
  await p.evaluate(() => localStorage.removeItem('pos_pay_setup')); state.refuse = { get_site_settings: 'down' }; await sell(); await pay.getByRole('button', { name: 'QR โค้ด', exact: true }).click(); await pay.getByText('โหลด QR ร้านไม่ได้').waitFor(); state.refuse = null
  await pay.getByText('02000000').waitFor({ timeout: 13000 }).catch(() => {}); check(`${label}: settings failed while online: the QR comes by itself`, await pay.getByText('02000000').count() === 1)
  check(`${label}: no page errors`, !x.errors.length, x.errors.join(' | '))
  await x.context.close()
}
// "you can sell as usual" and "you cannot give this discount now" must not look the same
async function capOffline() {
  const x = await openPos(browser, TARGET.origin, { look: 'new', size: { width: 1366, height: 768 } }), { page: p, state } = x, b = name => p.getByRole('button', { name, exact: true })
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await b('ส่วนลด').click(); await p.locator('aside button', { hasText: 'ใส่จำนวนเอง' }).click()
  await p.getByPlaceholder('จำนวนเงิน').fill('30000'); await p.locator('aside').getByRole('button', { name: /^รับเงิน/ }).click()
  const pay = p.getByRole('dialog', { name: 'รับเงิน', exact: true }); await pay.waitFor(); state.down = true; await x.context.setOffline(true)
  const no = pay.getByRole('alert').filter({ hasText: 'ส่วนลดเกินเพดานต้องใช้เน็ต' }); await no.waitFor({ timeout: 5000 }).catch(() => {})
  check('discount over the cap without internet: refused as an alert, not as a note', await no.count() === 1, await pay.innerText())
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/cap-offline.png` })
  await x.context.close()
}
await capOffline().catch(e => check('cap offline finished', false, String(e).slice(0, 400)))
await Promise.all([['pc', { width: 1366, height: 768 }], ['phone', { width: 390, height: 844 }]].map(([l, s]) => whilePaying(l, s).catch(e => check(`${l} finished`, false, String(e).slice(0, 400)))))
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
