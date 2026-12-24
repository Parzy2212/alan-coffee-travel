// A drawer shift left open since an earlier day: the POS says so before the customer pays, in both looks.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-overnight.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, SHOP } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const OLD = { session_id: '00000000-0000-4000-8000-000000000001', opened_at: '2026-01-01T02:00:00Z', opened_by: 'Noy', skipped_by: null }
const warn = p => p.getByRole('dialog', { name: 'ปิดกะเก่าก่อนขาย' })
// the exact-amount button exists only in the payment window, and has the same words in both looks
const payBox = p => p.getByRole('button', { name: 'พอดี', exact: true })
const calls = (s, fn) => s.rpc.filter(r => r.fn === fn).length
const sales = s => calls(s, 'checkout_order')
// the POS has asked the server once and kept the old shift
const knows = p => p.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('pos_overnight_')))
const forgot = p => p.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('pos_overnight_')))
// two frames: what an answer changes on screen has been drawn
const drawn = p => p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
const onBody = p => p.evaluate(() => document.activeElement === document.body)
const notice = p => p.getByRole('status').filter({ hasText: 'กะเก่า' })
const kept = p => p.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('alan-cafe-offline')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => { const n = open.result.transaction('pending-orders').objectStore('pending-orders').count(); n.onsuccess = () => done(n.result === 1) }
}))
const hold = (s, fn) => { let release; s.hold[fn] = new Promise(r => { release = r }); return () => { delete s.hold[fn]; release() } }
const asked = async (p, s, fn, n) => { while (calls(s, fn) < n) await p.evaluate(() => new Promise(done => requestAnimationFrame(done))) }

async function clearBill(p, look) {
  await p.getByRole('button', { name: look === 'new' ? 'ล้างบิล' : 'ล้าง', exact: true }).click()
  await p.getByRole('button', { name: 'ยืนยัน', exact: true }).click()
}

async function bill(p, look) {
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click()
  const add = p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ })
  if (await add.waitFor({ timeout: 1500 }).then(() => true, () => false)) await add.click()
}
const charge = (p, look) => look === 'new'
  ? p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click()
  : p.locator('button', { hasText: /^ชำระเงิน/ }).click()

async function run(browser, name, look, opts, steps) {
  let x
  try {
    x = await openPos(browser, APP, { look, ...opts }) // inside: a POS that does not come up is a FAIL, not the end of the run
    await steps(x.page, x.state); check(`${look}: ${name}, no page errors`, !x.errors.length, x.errors.join())
  } catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 400)) }
  await x?.context.close()
}

const browser = await launch()
await Promise.all(['new', 'classic'].map(async look => {
  await run(browser, 'shift left open', look, { overnight: OLD }, async (p, s) => {
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    check(`${look}: warned before the payment window`, await payBox(p).count() === 0 && (await warn(p).innerText()).includes('Noy'))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/overnight-${look}.png` })
    await warn(p).locator('input').fill('9999'); await p.keyboard.press('Enter')
    await warn(p).getByRole('alert').waitFor()
    check(`${look}: a wrong PIN does not open the payment`, await payBox(p).count() === 0 && sales(s) === 0)
    await warn(p).locator('input').fill('1234'); await p.keyboard.press('Enter')
    await warn(p).waitFor({ state: 'detached' })
    await payBox(p).first().waitFor()
    check(`${look}: a manager PIN leads straight to the payment`, s.rpc.filter(r => r.fn === 'cash_overnight_skip').length === 2)
  })
  await run(browser, 'close the shift from the warning', look, { overnight: OLD }, async (p, s) => {
    await bill(p, look); await charge(p, look); await warn(p).getByRole('button', { name: 'นับเงินและปิดกะ' }).click()
    await warn(p).waitFor({ state: 'detached' })
    check(`${look}: the warning leads to the drawer, nothing sold`, sales(s) === 0)
  })
  // another device closed the shift after this one last asked
  await run(browser, 'closed on another device', look, { overnight: OLD }, async (p, s) => {
    await knows(p); s.overnight = null
    const release = hold(s, 'cash_session_state')
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    release(); await warn(p).waitFor({ state: 'detached' }); await drawn(p)
    check(`${look}: the warning goes and the payment window does not open by itself`, await payBox(p).count() === 0 && calls(s, 'cash_overnight_skip') === 0)
    await charge(p, look); await payBox(p).first().waitFor()
  })
  await run(browser, 'PIN box focused, slow answer, then 1234 Enter', look, { overnight: OLD }, async (p, s) => {
    await knows(p); s.overnight = null
    const release = hold(s, 'cash_session_state')
    await bill(p, look); await charge(p, look); await warn(p).locator('input').click()
    release(); await forgot(p); await drawn(p)
    check(`${look}: a warning that goes by itself does not hand focus back to the charge button`, await onBody(p))
    await p.keyboard.type('1234'); await p.keyboard.press('Enter'); await drawn(p)
    await p.keyboard.press('1'); await drawn(p); await p.keyboard.press('Enter')
    await p.waitForTimeout(1500) // time for a sale to reach the stub, if one were sent
    check(`${look}: keys meant for the PIN save no bill`, sales(s) === 0, `sales ${sales(s)}`)
  })
  // Wi-Fi up, internet down: the browser still says online
  await run(browser, 'asking again gets no answer', look, { overnight: OLD }, async (p, s) => {
    await knows(p); s.hang.cash_session_state = true
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    await warn(p).waitFor({ state: 'detached', timeout: 30000 }); await notice(p).waitFor()
    check(`${look}: no answer within the time limit: the warning goes, payment does not open by itself`, await payBox(p).count() === 0 && await onBody(p))
    await charge(p, look); await payBox(p).first().waitFor()
    check(`${look}: and the sale can go on`, await warn(p).count() === 0)
    await p.keyboard.press('Escape'); await payBox(p).first().waitFor({ state: 'detached' })
    delete s.hang.cash_session_state
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))) // the POS asks again
    await notice(p).waitFor({ state: 'detached' }); await charge(p, look); await warn(p).waitFor()
    check(`${look}: a real answer brings the stop back`, await payBox(p).count() === 0 && sales(s) === 0)
  })
  await run(browser, 'closed by hand', look, { overnight: OLD }, async p => {
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    await p.keyboard.press('Escape'); await warn(p).waitFor({ state: 'detached' })
    const at = await p.evaluate(() => document.activeElement.innerText)
    check(`${look}: a warning closed by hand returns focus to the charge button`, /รับเงิน|ชำระเงิน/.test(at), at)
  })
  await run(browser, 'refusal with money already entered', look, {}, async (p, s) => {
    await bill(p, look); await charge(p, look); await payBox(p).first().waitFor()
    await p.keyboard.press('4') // 100,000 received
    s.refuse = { checkout_order: 'SHIFT_OVERNIGHT' } // and the server then knows of no old shift any more
    const before = calls(s, 'cash_session_state')
    await p.keyboard.press('Enter'); await warn(p).waitFor(); await asked(p, s, 'cash_session_state', before + 1)
    await p.waitForTimeout(500)
    check(`${look}: a warning over the payment window does not close by itself`, await warn(p).count() === 1)
    await p.keyboard.press('Escape'); await warn(p).waitFor({ state: 'detached' })
    s.refuse = null; await p.keyboard.press('Enter'); await asked(p, s, 'checkout_order', 2)
    check(`${look}: the amount entered is still there`, s.rpc.filter(r => r.fn === 'checkout_order')[1].args.p_amount_received === 100000)
  })
  // B2: the line hangs on the PIN check
  await run(browser, 'PIN check gets no answer', look, { overnight: OLD }, async (p, s) => {
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    s.hang.cash_overnight_skip = true
    await warn(p).locator('input').fill('1234'); await p.keyboard.press('Enter')
    await warn(p).getByRole('alert').waitFor({ timeout: 30000 })
    const said = await warn(p).getByRole('alert').innerText()
    check(`${look}: B2 says there is no internet`, said.includes('อินเทอร์เน็ต'), said)
    check(`${look}: B2 the buttons work again`, await warn(p).getByRole('button', { name: 'นับเงินและปิดกะ' }).isEnabled()
      && await warn(p).getByRole('button', { name: 'ขายต่อวันนี้' }).isEnabled() && await payBox(p).count() === 0)
    await p.keyboard.press('Escape'); await warn(p).waitFor({ state: 'detached' })
  })
  // B4: confirm on a slow line, close the payment window, clear the bill, then the refusal arrives
  for (const closedElsewhere of [false, true])
    await run(browser, `late refusal on an empty bill, ${closedElsewhere ? 'shift closed elsewhere' : 'manager PIN'}`, look, {}, async (p, s) => {
      await bill(p, look); await charge(p, look); await payBox(p).first().click()
      const release = hold(s, 'checkout_order')
      s.refuse = { checkout_order: 'SHIFT_OVERNIGHT' }
      await p.keyboard.press('Enter'); await asked(p, s, 'checkout_order', 1)
      await p.keyboard.press('Escape'); await payBox(p).first().waitFor({ state: 'detached' })
      await clearBill(p, look)
      if (!closedElsewhere) s.overnight = OLD
      const before = calls(s, 'cash_session_state')
      release()
      if (!closedElsewhere) {
        await warn(p).waitFor()
        await warn(p).locator('input').fill('1234'); await p.keyboard.press('Enter')
      } else {
        await warn(p).waitFor(); await asked(p, s, 'cash_session_state', before + 1)
        await p.keyboard.press('Escape')
      }
      await warn(p).waitFor({ state: 'detached' }); await drawn(p)
      check(`${look}: B4 no payment window for an empty bill (${closedElsewhere ? 'closed elsewhere' : 'PIN'})`, await payBox(p).count() === 0 && sales(s) === 1)
    })
  // B5: nothing fails silently, and full storage does not trap the cashier
  const fullStorage = () => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) { if (k.startsWith('pos_overnight_')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v) }
  }
  await run(browser, 'storage full', look, { overnight: OLD, init: fullStorage }, async (p, s) => {
    const warnings = []
    p.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()) })
    await bill(p, look); await charge(p, look); await warn(p).waitFor()
    await warn(p).locator('input').fill('1234'); await p.keyboard.press('Enter')
    await warn(p).waitFor({ state: 'detached' }); await payBox(p).first().waitFor()
    check(`${look}: B5 full storage: a manager PIN still opens the payment, and it is logged`, warnings.some(w => w.includes('not remembered')) && calls(s, 'cash_overnight_skip') === 1, warnings.join(' | '))
  })
  await run(browser, 'server refuses to say', look, { overnight: OLD }, async (p, s) => {
    const warnings = []
    p.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()) })
    await knows(p); s.refuse = { cash_session_state: 'permission denied' }
    await bill(p, look)
    const logged = p.waitForEvent('console', m => m.text().includes('could not ask'))
    await charge(p, look); await logged
    check(`${look}: B5 a refused question is logged and the warning stays`, await warn(p).count() === 1 && await payBox(p).count() === 0, warnings.join(' | '))
  })
  await run(browser, 'saved copy unreadable', look, { storage: { [`pos_overnight_${SHOP}`]: '{broken' } }, async p => {
    await bill(p, look); await charge(p, look); await payBox(p).first().waitFor()
    check(`${look}: B5 an unreadable saved copy does not break the POS`, await warn(p).count() === 0)
  })
  // no internet: what the device remembers may be out of date, and offline bills are accepted
  await run(browser, 'saved copy only, device offline', look, { overnight: OLD }, async (p, s) => {
    await knows(p); await bill(p, look)
    s.down = true; await p.context().setOffline(true)
    await notice(p).waitFor({ timeout: 20000 })
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/offline-${look}.png` })
    await charge(p, look); await payBox(p).first().waitFor()
    check(`${look}: offline, a remembered shift does not block the sale`, await warn(p).count() === 0)
    await payBox(p).first().click(); await p.keyboard.press('Enter'); await payBox(p).first().waitFor({ state: 'detached' })
    check(`${look}: offline, the bill is kept on the device`, await kept(p))
  })
  await run(browser, 'back online', look, { overnight: OLD }, async (p, s) => {
    await knows(p); await bill(p, look); await p.context().setOffline(true)
    await notice(p).waitFor({ timeout: 20000 })
    await p.context().setOffline(false); await notice(p).waitFor({ state: 'detached', timeout: 20000 })
    await charge(p, look); await warn(p).waitFor()
    check(`${look}: online again, the warning stops the sale as before`, await payBox(p).count() === 0 && sales(s) === 0)
  })
  await run(browser, 'server not answering, device online', look, { overnight: OLD }, async (p, s) => {
    await knows(p); await bill(p, look)
    s.down = true; await charge(p, look); await notice(p).waitFor(); await warn(p).waitFor({ state: 'detached' })
    await charge(p, look); await payBox(p).first().click(); await p.keyboard.press('Enter'); await payBox(p).first().waitFor({ state: 'detached' })
    check(`${look}: server out of reach: the bill is kept on the device`, await kept(p))
  })
  for (const [name, opts] of [['no old shift', {}], ['already let pass today', { overnight: { ...OLD, skipped_by: 'Manager' } }], ['practice mode', { overnight: OLD, storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } }]])
    await run(browser, name, look, opts, async p => {
      await bill(p, look); await charge(p, look); await payBox(p).first().waitFor()
      check(`${look}: ${name}: payment opens at once`, await warn(p).count() === 0)
    })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
