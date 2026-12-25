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
for (const [width, height] of [[1920, 1080], [1366, 768], [1300, 800], [1280, 800], [1100, 700], [1024, 768], [900, 600], [800, 600], [700, 520], [390, 844]]) for (const lang of ['th', 'en', 'lo']) {
  const x = await openPos(browser, APP, { look: 'new', lang, size: { width, height } })
  await x.page.locator('header button').first().waitFor()
  // a busy hour: many cups, many held bills and somebody with a long name
  x.state.queue = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, queue_number: i + 1, status: 'paid', items: [], total_lak: 1, created_at_vt: new Date().toISOString() }))
  x.state.held = Array.from({ length: 12 }, (_, i) => ({ id: `00000000-0000-4000-8000-0000000009${i + 10}`, table_name: `T${i}`, customer_name: null, cart: [], total: 28000, note: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 9e6).toISOString() }))
  await x.page.evaluate(() => { const e = JSON.parse(localStorage.getItem('alan_active_employee')); localStorage.setItem('alan_active_employee', JSON.stringify({ ...e, name: 'Somphone Vongphachanh-Sisouk' })) })
  await x.page.reload(); await x.page.locator('header button', { hasText: '25' }).waitFor(); await x.page.waitForTimeout(400)
  const a = await x.page.evaluate(audit), wrong = [...a.spill, ...a.small, ...(a.wide ? ['sideways scroll'] : [])]
  check(`${width}x${height} ${lang}: names inside, 44px, no sideways scroll`, !wrong.length, wrong.join(' | '))
  if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/top-${width}-${lang}.png` })
  await x.context.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
