// Held bills: one held for longer than 4 hours (a table that has not paid) stays on the list and can be brought back,
// and a bill held in practice mode never comes back as a real one, nor a real one as practice.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-held-bills.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const practice = () => ({ storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } })
const UI = {
  new: {
    add: p => p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(),
    hold: p => p.locator('aside').getByRole('button', { name: 'พักบิล', exact: true }).click(),
    save: async (p, name) => { const d = p.getByRole('dialog', { name: 'พักบิล' }); await d.getByLabel('ชื่อลูกค้า').fill(name); await d.getByRole('button', { name: 'พักบิล', exact: true }).click(); await d.waitFor({ state: 'detached' }) },
    list: p => p.getByRole('button', { name: /^บิลที่พัก/ }).click(),
    inBill: p => p.locator('aside').getByText('ครัวซองต์'),
  },
  classic: {
    add: p => p.locator('button', { hasText: 'ครัวซองต์' }).first().click(),
    hold: p => p.locator('button', { hasText: /พักออเดอร์$/ }).click(),
    save: async (p, name) => { const box = p.getByPlaceholder('(ไม่บังคับ)'); await box.fill(name); await p.locator('button', { hasText: /^พักออเดอร์$/ }).last().click(); await box.waitFor({ state: 'detached' }) },
    list: p => p.locator('button', { hasText: /^📋 พัก/ }).first().click(),
    inBill: p => p.getByText('ชำระเงิน 28,000 LAK'),
  },
}
const back = p => p.locator('button', { hasText: 'เรียกคืน' })

const browser = await launch()
async function run(name, look, opts, steps) {
  const x = await openPos(browser, APP, { look, ...opts })
  try { await steps(x.page, x.state, x); check(`${look}: ${name}, no page errors`, !x.errors.length, x.errors.join()) }
  catch (e) { check(`${look}: ${name}`, false, String(e).slice(0, 900)) }
  await x.context.close()
}
const holdOne = async (p, ui, name) => { await ui.add(p); await ui.hold(p); await ui.save(p, name) }

await Promise.all(['new', 'classic'].map(async look => {
  const ui = UI[look], shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}-${look}.png` })
  await run('a bill held since yesterday', look, {}, async (p, s) => {
    await holdOne(p, ui, 'Table waiting')
    Object.assign(s.held[0], { created_at: new Date(Date.now() - 26 * 36e5).toISOString(), expires_at: new Date(Date.now() - 22 * 36e5).toISOString() })
    await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 }); await ui.list(p)
    await p.getByText('Table waiting').waitFor(); await shot(p, 'held-long')
    check(`${look}: it is marked as held for long`, await p.getByText('ค้างนาน').count() === 1)
    await back(p).click(); await ui.inBill(p).waitFor()
    check(`${look}: and comes back to the bill`, s.held.length === 0)
  })
  await run('a practice bill after practice mode', look, practice(), async (p, s) => {
    await holdOne(p, ui, 'Practice guest')
    await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click()
    await ui.list(p); await p.getByText('Practice guest').waitFor(); await back(p).click()
    await p.getByText('บิลนี้พักไว้ตอนฝึก').waitFor(); await shot(p, 'held-practice')
    check(`${look}: it is not brought back as a real bill`, s.held.length === 1 && await ui.inBill(p).count() === 0)
  })
  await run('a practice bill during practice mode', look, practice(), async (p, s) => {
    await holdOne(p, ui, 'Practice guest'); await ui.list(p); await back(p).click(); await ui.inBill(p).waitFor()
    check(`${look}: it comes back while practising`, s.held.length === 0)
  })
  await run('a real bill during practice mode', look, practice(), async (p, s) => {
    await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click(); await holdOne(p, ui, 'Real guest')
    await p.evaluate(until => localStorage.setItem('pos_test_mode', until), new Date(Date.now() + 18e5).toISOString())
    await p.reload(); await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().waitFor({ timeout: 20000 })
    await ui.list(p); await back(p).click(); await p.getByText('บิลนี้เป็นบิลจริง').waitFor()
    check(`${look}: it is not turned into a practice bill`, s.held.length === 1 && await ui.inBill(p).count() === 0)
  })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
