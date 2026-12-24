// The owner sees a forgotten clock-out and fills in the time; a manager only sees it. Every answer is made up here, no database.
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 (see local-copy-browser.mjs):
//   COPY_JWT_SECRET=any-long-text node scripts/test-shift-history.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const SHOP = '00000000-0000-4000-8000-0000000000a1', EMP = '00000000-0000-4000-8000-0000000000e1'
const day = (back, h) => { const d = new Date(); d.setDate(d.getDate() - back); d.setHours(h, 0, 0, 0); return d }
const field = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const browser = await launch()

async function visit(role, size) {
  const id = `${role} ${size.width}`, start = day(2, 18)
  const forgotten = { id: 'f1', clocked_in: start.toISOString(), clocked_out: start.toISOString(), total_minutes: 0 }
  const normal = { id: 'n1', clocked_in: day(3, 8).toISOString(), clocked_out: day(3, 12).toISOString(), total_minutes: 240 }
  const patches = []; let taken = false
  const answer = (u, q) => {
    const t = u.pathname.replace('/rest/v1/', ''), body = rows => ({ status: 200, body: rows })
    if (!u.pathname.startsWith('/rest/v1/')) return
    if (t === 'shop_users') return body([{ shop_id: SHOP, role, active: true }])
    if (t === 'shops') return body({ id: SHOP, name: 'Test Shop' })
    if (t === 'employees') return body([{ id: EMP, name: 'Test Person', role: 'cashier', is_active: true, notes: null }])
    if (t === 'rpc/get_employee_hourly_rates') return body([{ employee_id: EMP, hourly_rate: 20000 }])
    if (t === 'employee_shifts' && q.method() === 'PATCH') {
      const sent = q.postDataJSON(); patches.push({ sent, only: u.searchParams.get('clocked_out') })
      return body(taken ? [] : [{ ...forgotten, ...sent, total_minutes: Math.round((new Date(sent.clocked_out) - start) / 60000) }])
    }
    if (t === 'employee_shifts') return body(u.searchParams.get('clocked_out') ? [] : [forgotten, normal])
    return body([])
  }
  const { context, page, errors } = await openContext(browser, { size, signedIn: { id: '00000000-0000-4000-8000-0000000000b1', email: 'x@local.test' }, intercept: answer })
  try {
    await page.goto(APP + '/shop/team/employees')
    await page.getByText('Test Person').first().waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: '⋮' }).first().click()
    await page.getByText('ดูประวัติ').click()
    await page.getByText(/ลืมลงเวลาออก 1 ครั้ง/).waitFor({ timeout: 10000 })
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${role}-${size.width}-1.png` })
    const total = page.getByText('ชั่วโมงรวม', { exact: true }).locator('..')
    check(`${id}: the forgotten shift is not in the hours`, (await total.innerText()).includes('4 ชม. 0 น.'), await total.innerText())
    const input = page.getByLabel(/เวลาออกของวันที่/)
    if (role === 'manager') check(`${id}: sees it, cannot fill it in`, await input.count() === 0 && await page.getByText('ให้เจ้าของร้านใส่').count() === 1)
    else {
      check(`${id}: no pay of 0 for it`, await page.getByText('0 ₭', { exact: true }).count() === 0)
      const save = page.getByRole('button', { name: 'บันทึก', exact: true })
      await save.click(); check(`${id}: empty time is refused`, await page.getByText('ใส่วันและเวลาที่ออก').count() === 1 && !patches.length)
      await input.fill(field(day(2, 17))); await save.click(); check(`${id}: a time before the start is refused`, await page.getByText('เวลาออกต้องหลังเวลาเข้า').count() === 1 && !patches.length)
      taken = true; await input.fill(field(day(2, 23))); await save.click(); await page.getByText('ถูกแก้จากเครื่องอื่นแล้ว').waitFor()
      check(`${id}: corrected elsewhere: said, still marked`, await page.getByText(/ลืมลงเวลาออก 1 ครั้ง/).count() === 1)
      taken = false; await save.click(); await page.getByText(/ลืมลงเวลาออก 1 ครั้ง/).waitFor({ state: 'detached' })
      const last = patches.at(-1)
      check(`${id}: saves the time, only while it is still marked`, last.sent.clocked_out === day(2, 23).toISOString() && last.only === `eq.${forgotten.clocked_in}`, JSON.stringify(last))
      check(`${id}: hours and pay follow`, (await total.innerText()).includes('9 ชม. 0 น.') && await page.getByText('180,000 ₭').count() === 1, await total.innerText())
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${role}-${size.width}-2.png` })
    }
    check(`${id}: fits, no page errors`, !errors.length && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), errors.join())
  } catch (e) { check(id, false, String(e).slice(0, 400)); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${role}-${size.width}-fail.png` }) }
  await context.close()
}
await Promise.all(['owner', 'manager'].flatMap(r => [{ width: 1366, height: 768 }, { width: 390, height: 844 }].map(s => visit(r, s))))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
