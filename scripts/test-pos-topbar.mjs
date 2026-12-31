// The names in the top bar must fit their buttons, also in a busy hour, on every screen a till can have, in three languages.
//   node scripts/test-pos-topbar.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
for (const [width, height] of [[1920, 1080], [1366, 768], [1300, 800], [1280, 800], [1100, 700], [1024, 768], [1000, 700], [900, 600], [800, 600], [700, 520], [390, 844], [360, 740], [320, 640]]) for (const lang of ['th', 'en', 'lo']) {
  const x = await openPos(browser, APP, { look: 'new', lang, size: { width, height } })
  await x.page.locator('header button').first().waitFor()
  // a busy hour: many cups, many held bills and somebody with a long name
  x.state.queue = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, queue_number: i + 1, status: 'paid', items: [], total_lak: 1, created_at_vt: new Date().toISOString() }))
  x.state.held = Array.from({ length: 12 }, (_, i) => ({ id: `00000000-0000-4000-8000-0000000009${i + 10}`, table_name: `T${i}`, customer_name: null, cart: [], total: 28000, note: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 9e6).toISOString() }))
  await x.page.evaluate(() => { const e = JSON.parse(localStorage.getItem('alan_active_employee')); localStorage.setItem('alan_active_employee', JSON.stringify({ ...e, name: 'Somphone Vongphachanh-Sisouk' })) })
  await x.page.reload(); await x.page.locator('header button', { hasText: '25' }).waitFor(); await x.page.waitForTimeout(400)
  // with bills waiting on a phone the "no internet" label is a button that carries their number
  for (const net of ['online', 'no internet', ...(width < 700 ? ['no internet, 3 bills waiting'] : [])]) {
    if (net === 'no internet') { await x.context.setOffline(true); await x.page.locator('header [role=status]').waitFor() }
    if (net.endsWith('waiting')) {
      await x.page.evaluate(() => new Promise((done, fail) => {
        const open = indexedDB.open('alan-cafe-offline')
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('pending-orders', 'readwrite')
          for (const n of [1, 2, 3]) tx.objectStore('pending-orders').put({ id: `aaaaaaaa-0000-4000-8000-0000000000b${n}`, createdAt: Date.now(), attempts: 0, lastAttempt: null, payload: { fn: 'checkout_order', args: { p_queue_number: 900 + n } } })
          tx.oncomplete = () => { open.result.close(); done() }
        }
      }))
      await x.page.evaluate(() => window.dispatchEvent(new Event('alan:queue-changed')))
      await x.page.locator('header button', { hasText: '· 3' }).waitFor()
    }
    const a = await x.page.evaluate(audit)
    // the root hides what sticks out, so a button off the screen makes no sideways scroll
    const off = await x.page.evaluate(() => [...document.querySelectorAll('header button')].filter(b => b.getBoundingClientRect().right > innerWidth).map(b => `off the screen: ${b.ariaLabel ?? b.textContent}`))
    const covered = await x.page.evaluate(() => [...document.querySelectorAll('header button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }).map(b => `covered: ${b.ariaLabel ?? b.textContent}`))
    const wrong = [...a.spill, ...a.small, ...off, ...covered, ...(a.wide ? ['sideways scroll'] : [])]
    check(`${width}x${height} ${lang} ${net}: names inside, 44px, all on the screen`, !wrong.length, wrong.join(' | '))
  }
  if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/top-${width}-${lang}.png` })
  await x.context.close()
}
// Many look for a paid bill among the held ones: that window must lead to it, and the page that opens has the name of its button
for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  const x = await openPos(browser, APP, { look: 'new', size }), p = x.page, b = name => p.getByRole('button', { name, exact: true })
  if (size.width < 700) await b('เพิ่มเติม').click()
  await p.getByRole('button', { name: /^เรียกบิลที่พักไว้/ }).last().click()
  await p.getByRole('dialog', { name: /^เรียกบิลที่พักไว้/ }).getByRole('button', { name: 'บิลที่จ่ายเงินแล้ว: พิมพ์ซ้ำหรือยกเลิก' }).dblclick() // the second tap must not press what the drawer brings there
  await p.getByRole('dialog', { name: 'คิว / ใบเสร็จ' }).waitFor(); await p.waitForTimeout(600)
  check(`${size.width}: from the held bills to the paid ones, one window at a time`, await p.getByRole('dialog').count() === 1)
  await x.context.close()
}
// what is pressed all day is on the bar; the rest, and above all clocking out, is behind ☰. Only a manager or an owner is led to the income
for (const role of ['cashier', 'manager', 'owner']) for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  const x = await openPos(browser, APP, { look: 'new', size, role }), p = x.page, box = p.getByRole('dialog', { name: 'เพิ่มเติม' })
  const bar = (await p.locator('header button').allInnerTexts()).join(' '), tag = `${role} ${size.width}`
  check(`${tag}: no clock-out, shift or practice on the bar`, !/พนักงานขาย|ลงเวลา|กะ|ฝึก|ปัญหา/.test(bar), bar)
  await p.getByRole('button', { name: 'เพิ่มเติม' }).click(); await box.waitFor()
  const income = box.getByRole('link', { name: 'ดูรายได้ / หลังร้าน' })
  check(`${tag}: ${role === 'cashier' ? 'no way' : 'a way'} to the income`, await income.count() === (role === 'cashier' ? 0 : 1))
  check(`${tag}: clock-out is the last button`, /พนักงานขาย/.test(await box.getByRole('button').last().innerText()))
  const a = await p.evaluate(audit); check(`${tag}: names inside, 44px`, !a.spill.length && !a.small.length, [...a.spill, ...a.small].join(' | '))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/more-${role}-${size.width}.png` })
  if (role === 'owner') { await income.click(); check(`${tag}: it opens the back office`, await p.waitForURL('**/cafe', { timeout: 15000 }).then(() => true, () => false), p.url()) }
  await x.context.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
