// POS on phone and tablet: one header row, menu and bill side by side on a landscape tablet, nothing
// hidden behind the bottom bar, and a sale in few taps. Shop data is made up (pos-look-stub.mjs).
//   node scripts/test-pos-mobile.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync, readFileSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const b = (p, name) => p.getByRole('button', { name, exact: true })

const SIZES = [
  ['360', { width: 360, height: 740 }, 'phone'],
  ['390', { width: 390, height: 844 }, 'phone'],
  ['844x390', { width: 844, height: 390 }, 'phone'],
  ['768x1024', { width: 768, height: 1024 }, 'phone'],
  ['853x533', { width: 853, height: 533 }, 'side'],
  ['1024x768', { width: 1024, height: 768 }, 'side'],
  ['1440', { width: 1440, height: 900 }, 'side'],
]
// what is on screen, measured in the page
function layout() {
  const rect = s => document.querySelector(s)?.getBoundingClientRect()
  const header = rect('header'), rail = rect('nav'), bill = rect('aside'), bar = rect('[class*="look_bar"]')
  const tops = [...document.querySelectorAll('header > *')].filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 })
  return {
    header: header.height, oneRow: tops.every(y => Math.abs(y - tops[0]) < 12), rail: rail.height,
    billShown: !!bill && bill.width > 0, billRight: !!bill && bill.width > 0 && bill.right >= innerWidth - 1 && bill.width < innerWidth,
    barShown: !!bar && bar.height > 0, sideways: document.documentElement.scrollWidth > innerWidth + 1,
    keyHints: document.querySelector('header input').placeholder.includes('/'),
  }
}

for (const [name, size, kind] of SIZES) {
  const touch = name !== '1440'
  const x = await openPos(browser, APP, { look: 'new', size, touch }), { page: p, state } = x
  try {
    const shot = async n => { await p.waitForTimeout(200); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${n}.png` }) }
    await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click()
    await p.locator('main button', { hasText: 'ชาดำเย็น' }).first().click(); await shot('2-options'); await p.locator('button', { hasText: 'เพิ่มลงบิล' }).click()
    await shot('1-sell')
    const l = await p.evaluate(layout)
    check(`${name}: header is one row`, l.oneRow && l.header <= 72, JSON.stringify(l))
    check(`${name}: no sideways scroll`, !l.sideways)
    check(`${name}: ${kind === 'side' ? 'menu and bill side by side' : 'phone layout with the bottom bar'}`, kind === 'side' ? l.billRight && !l.barShown : l.barShown && !l.billShown, JSON.stringify(l))
    check(`${name}: key hint only with a mouse`, l.keyHints === !touch)
    // the last menu card can be scrolled clear of the bottom bar
    const last = p.locator('main [class*="look_itemMain"]').last()
    await last.evaluate(e => { for (let n = e.parentElement; n; n = n.parentElement) n.scrollTop = n.scrollHeight })
    const free = await last.evaluate(e => { const r = e.getBoundingClientRect(), bar = document.querySelector('[class*="look_bar"]'), limit = bar && bar.checkVisibility() ? bar.getBoundingClientRect().top : innerHeight; return { bottom: r.bottom, limit } })
    check(`${name}: last card is not hidden`, free.bottom <= free.limit + 1, JSON.stringify(free))
    await shot('3-bottom')
    // cash for the exact amount: open payment, "exact", confirm = three taps from the selling screen
    if (kind === 'side') await p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click()
    else await p.locator('[class*="look_bar"] button').last().click()
    await shot('4-pay')
    await b(p, 'พอดี').click()
    await p.locator('button', { hasText: /^รับเงินแล้ว/ }).click()
    await b(p, 'บิลใหม่').waitFor(); await shot('5-done')
    check(`${name}: sale in three taps`, state.orders.length === 1)
    await b(p, 'บิลใหม่').click()
    if (kind === 'phone') {
      await b(p, 'ฝึกขาย / แจ้งปัญหา').click(); await shot('6-more')
      await p.getByRole('dialog').getByRole('button', { name: /พนักงานขาย/ }).click()
      check(`${name}: leaving the shift is in the menu`, await p.getByRole('dialog', { name: 'เลิกงาน' }).isVisible())
      await p.getByRole('dialog', { name: 'เลิกงาน' }).getByRole('button', { name: 'ยกเลิก' }).click()
      await p.keyboard.press('Escape')
    }
    check(`${name}: no page errors`, !x.errors.length && !state.unknown.length, [...x.errors, ...state.unknown].join())
  } catch (e) { check(`${name}: finished`, false, String(e.stack).slice(0, 600)); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-fail.png` }) }
  await x.context.close()
}
// the open bill is a window: focus goes in and stays in, comes back afterwards, and lets go when a turned tablet shows bill and menu together
{
  const x = await openPos(browser, APP, { look: 'new', size: { width: 768, height: 1024 }, touch: true }), p = x.page
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click()
  const at = () => p.evaluate(() => document.activeElement?.closest('aside') ? 'bill' : document.activeElement?.textContent ?? '')
  const tabs = async n => { const seen = new Set(); for (let i = 0; i < n; i++) { await p.keyboard.press('Tab'); seen.add(await at()) } return [...seen] }
  const view = p.locator('[class*="look_bar"] button').first()
  await view.click(); check('open bill: focus is in it', await at() === 'bill', await at())
  check('open bill: Tab stays in it', String(await tabs(25)) === 'bill')
  await p.locator('aside').getByRole('button', { name: 'กลับไปเมนู' }).click()
  check('open bill closed: focus is back on "view bill"', (await at()).startsWith(await view.innerText()), await at())
  await view.click(); await p.setViewportSize({ width: 1024, height: 768 }); await p.waitForTimeout(200)
  check('open bill, tablet turned: Tab reaches the menu again', (await tabs(25)).length > 1)
  await x.context.close()
}
check('the installed app may turn either way', JSON.parse(readFileSync('public/manifest.json', 'utf8')).orientation === 'any')
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
