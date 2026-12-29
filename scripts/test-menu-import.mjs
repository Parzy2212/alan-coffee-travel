// Bringing in many menu items or ingredients: the amount that is sent is the amount that was pasted or typed. No database.
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999 (see local-copy-browser.mjs):
//   COPY_JWT_SECRET=any-long-text node scripts/test-menu-import.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const SHOP = '00000000-0000-4000-8000-0000000000a1', USER = '00000000-0000-4000-8000-0000000000b1'
const browser = await launch()
// isVisible is also true far off the screen
const onScreen = async l => await l.count() > 0 && await l.first().evaluate(e => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth })
const inView = async l => await l.count() > 0 && await l.first().evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })
const cell = (page, c) => page.locator(`[data-cell="${c}"]`).inputValue()
async function run(name, { paste, typed, stock, sent, refused, shot, shows, says, rows, stays, slow, confirm, body, then }) {
  const posts = [], table = stock ? 'inventory' : 'recipes'
  const { page, context } = await openContext(browser, { size: { width: 393, height: 830 }, signedIn: { id: USER, email: 'x@local.test' }, intercept: (u, q) => {
    if (!u.pathname.startsWith('/rest/v1/')) return
    const t = u.pathname.replace('/rest/v1/', '')
    if (t === table && q.method() === 'POST') { const row = q.postDataJSON(); posts.push(row); if (slow) return new Promise(done => setTimeout(() => done({ status: 201, body: [] }), 1500)); if ((row.product_name ?? row.name) === 'Broken') return { status: 500, body: { message: 'server says no' } }; if ((row.product_name ?? row.name) === 'Page') return { status: 502, body: { message: '<html>502</html>' } }; return { status: 201, body: [] } }
    return { status: 200, body: t === 'shop_users' ? [{ shop_id: SHOP, role: 'owner', active: true, user_id: USER }] : [] }
  } })
  page.setDefaultTimeout(9000)
  try {
    await page.goto(APP + '/cafe/import'); const go = page.getByRole('button', { name: /^นำเข้า \d+ รายการ$/ }); await go.waitFor()
    if (stock) await page.getByRole('button', { name: /วัตถุดิบ/ }).first().click()
    for (const [cell, v] of typed ?? []) await page.locator(`[data-cell="${cell}"]`).fill(v)
    if (paste) { await page.getByRole('button', { name: /วาง CSV/ }).click(); await page.getByLabel('ข้อความ CSV').fill(paste); await page.getByRole('button', { name: 'นำเข้า CSV' }).click() }
    if (SHOTS && shot) await page.screenshot({ path: `${SHOTS}/${shot}.png` })
    for (const v of shows ?? []) {
      const box = page.locator(`input[value="${v}"]`)
      check(`${name}: ${v} can be read whole on a phone`, await box.count() === 1 && await box.evaluate(e => { const r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth && r.left >= 0 && r.right <= innerWidth }))
    }
    if (rows) check(`${name}: no empty rows left above`, await page.locator('tbody tr').count() === rows)
    if (confirm) { check(`${name}: asked first`, await go.isDisabled() && await onScreen(page.getByText(confirm))); await page.getByRole('button', { name: 'ถูกแล้วทั้งหมด' }).click() }
    if (await go.isEnabled()) await go.click()
    if (slow) check(`${name}: the table is locked`, await page.locator('[data-cell="0-0"]').isDisabled() && await page.getByRole('button', { name: /เพิ่มแถว/ }).isDisabled())
    await page.waitForTimeout(slow ? 2300 : 900)
    if (slow) check(`${name}: open again afterwards`, await page.locator('[data-cell="0-0"]').isEnabled())
    const got = posts.map(p => stock ? [p.name, p.current_qty, p.cost_per_unit] : [p.product_name, p.price_lak])
    check(name, JSON.stringify(got) === JSON.stringify(refused ? [] : sent), `sent ${JSON.stringify(got)}`)
    if (body) check(`${name}: everything else that was written is sent`, Object.entries(body).every(([k, v]) => posts[0]?.[k] === v), JSON.stringify(posts[0]))
    if (then) await then(page, (what, ok) => check(`${name}: ${what}`, ok))
    if (stays) check(`${name}: only the row that failed stays`, await page.locator('tbody tr').count() === 1 && await page.locator('[data-cell="0-0"]').inputValue() === stays)
    if (refused) check(`${name}: the row is marked`, await page.getByText('⚠').count() > 0)
    if (says) check(`${name}: the reason is on the screen`, await onScreen(page.getByText(says)))
  } catch (e) { check(`${name}: finished`, false, String(e).slice(0, 200)) } finally { await context.close() }
}
const cases = [
  ['plain number', { paste: 'Espresso, 15000, ເອສເປຣໂຊ, Coffee', sent: [['Espresso', 15000]] }],
  ['copied from Excel (tabs)', { paste: 'Latte\t25,000\tລາເຕ້\tCoffee\nMocha\t30000\t\t', sent: [['Latte', 25000], ['Mocha', 30000]], shot: 'excel' }],
  ['price in quotes', { paste: 'Latte, "25,000", ລາເຕ້, Coffee', sent: [['Latte', 25000]] }],
  ['price with a bare comma', { paste: 'Latte,25,000,ລາເຕ້,Coffee\nSet,1,250,000', sent: [['Latte', 25000], ['Set', 1250000]], shows: ['1250000', 'ລາເຕ້', 'Coffee'], rows: 2, shot: 'million' }],
  ['price with the currency', { paste: 'Latte\t25,000 ₭', sent: [['Latte', 25000]] }],
  ['price with a dot for thousands', { paste: 'Latte\t25.000\nSet\t1.250.000', sent: [['Latte', 25000], ['Set', 1250000]] }],
  ['price typed with a dot for thousands', { typed: [['0-0', 'Latte'], ['0-1', '25.000']], sent: [['Latte', 25000]] }],
  ['a row without a price is not lost', { paste: 'Latte\t25000\nMocha\t', refused: true, says: /แถว 2: ราคาต้อง/ }],
  ['a negative price is refused', { paste: 'Latte\t-25000', refused: true }],
  ['a row the server refuses stays', { paste: 'Latte\t25000\r\nBroken\t9000\r\n', sent: [['Latte', 25000], ['Broken', 9000]], stays: 'Broken' }],
  ['stock: 1.500 can mean two amounts and is refused', { stock: true, paste: 'Beans\t\tg\t1.500\t80', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock: half a kilo', { stock: true, paste: 'Beans\t\tkg\t0.500\t80000', sent: [['Beans', 0.5, 80000]] }],
  ['price typed with a comma', { typed: [['0-0', 'Latte'], ['0-1', '25,000']], sent: [['Latte', 25000]] }],
  ['price 0 is refused', { paste: 'Latte, 0', refused: true }],
  ['price with a letter is refused', { paste: 'Latte, 25k', refused: true, says: /แถว 1: ราคาต้อง/, shot: 'refused' }],
  ['pasting keeps the row already typed', { typed: [['0-0', 'Tea'], ['0-1', '12000']], paste: 'Latte, 25000', sent: [['Tea', 12000], ['Latte', 25000]] }],
  ['stock: amounts with a comma', { stock: true, paste: 'Beans\tເມັດ\tg\t1,500\t2,250.5', sent: [['Beans', 1500, 2250.5]], shows: ['Beans', 'ເມັດ', '1,500', '2,250.5'], rows: 1, shot: 'stock' }],
  ['two rows with one name keep their own price', { typed: [['0-0', 'Tea'], ['0-1', '12000']], paste: 'Tea, 9000', sent: [['Tea', 12000], ['Tea', 9000]] }],
  ['a price without a name is not lost', { typed: [['0-0', 'Tea'], ['0-1', '12000'], ['1-1', '25000']], refused: true, says: /แถว 2: ต้องมีชื่อ/ }],
  ['pasting keeps a row that only has its Lao name', { typed: [['0-2', 'ຊາ']], paste: 'Latte, 25000', refused: true, says: /แถว 1: ต้องมีชื่อ/ }],
  ['stock: a cost without a name is not lost', { stock: true, typed: [['0-0', 'Beans'], ['0-3', '1000'], ['1-4', '80']], refused: true, says: /แถว 2: ต้องมีชื่อ/ }],
  ['price without quotes: 25,000 ₭', { paste: 'Latte,25,000 ₭,ລາເຕ້', sent: [['Latte', 25000]], shows: ['ລາເຕ້'] }],
  ['price without quotes: 25,000 kip', { paste: 'Latte,25,000 kip,ລາເຕ້', sent: [['Latte', 25000]], shows: ['ລາເຕ້'] }],
  ['price without quotes: ₭25,000', { paste: 'Latte,₭25,000,ລາເຕ້', sent: [['Latte', 25000]], shows: ['ລາເຕ້'] }],
  ['price without quotes: 25,000.00', { paste: 'Latte,25,000.00,ລາເຕ້', sent: [['Latte', 25000]], shows: ['ລາເຕ້'] }],
  ['price without quotes:  25, 000', { paste: 'Latte, 25, 000,ລາເຕ້', sent: [['Latte', 25000]], shows: ['ລາເຕ້'] }],
  ['price of a million with the currency', { paste: 'Set,1,250,000 ກີບ', sent: [['Set', 1250000]] }],
  ['a million copied from Excel', { paste: 'Set\t1,250,000', sent: [['Set', 1250000]] }],
  ['stock refused: a comma too many in the middle', { stock: true, paste: 'Beans,,g,1,500,80', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['tabs are never joined', { paste: 'Water\t10000\t500', sent: [['Water', 10000]], shows: ['500'] }],
  ['price with kip in words', { paste: 'Latte\t25,000 kip\nTea\t9000 ກີບ', sent: [['Latte', 25000], ['Tea', 9000]] }],
  ['another currency is refused', { paste: 'Latte,25,000 USD', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['minus before a split price is refused', { paste: 'Latte,-25,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['Lao digits are refused', { paste: 'Latte\t໒໕໐໐໐', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a heading line is refused', { paste: 'name,price,lao,category\nTea,9000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['stock: 1,500 at the end can mean two things and is asked', { stock: true, paste: 'Beans,,g,1,500\nSugar,,g,500,120', confirm: /แถว 1: Beans จำนวน 1 ราคา\/หน่วย 500/, sent: [['Beans', 1, 500], ['Sugar', 500, 120]] }],
  ['stock refused: 25,000 at the end', { stock: true, paste: 'Milk,,ml,25,000', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock refused: semicolons', { stock: true, paste: 'Beans;;g;500;80', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock refused: spaces', { stock: true, paste: 'Beans g 500 80', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock refused: a heading line', { stock: true, paste: 'Dairy\nMilk,,ml,2000,15', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock refused: a missing column', { stock: true, paste: 'Beans,g,1000,80', refused: true, says: /แถว 1: หน่วยต้อง/ }],
  ['stock refused: an empty amount', { stock: true, paste: 'Beans\t\tg\t\t80', refused: true, says: /แถว 1: จำนวนต้อง/ }],
  ['stock refused: an empty cost', { stock: true, paste: 'Beans,,g,500,', refused: true, says: /แถว 1: ราคา/ }],
  ['stock refused: a cost with a letter', { stock: true, paste: 'Beans,,g,100,25k', refused: true, says: /แถว 1: ราคา/ }],
  ['stock: a cost of 0 that is written', { stock: true, paste: 'Beans,,g,1500,0', sent: [['Beans', 1500, 0]] }],
  ['a price alone says what is missing', { typed: [['0-1', '25000']], refused: true, says: /แถว 1: ต้องมีชื่อ/ }],
  ['nothing typed while sending is lost', { paste: 'Latte\t25000', sent: [['Latte', 25000]], slow: true }],
  ['stock: long names and amounts on a phone', { stock: true, paste: 'Arabica coffee beans dark roast\tເມັດກາເຟອາຣາບິກາ\tg\t1,250,000\t1,250,000.5\nMilk\t\tml\t25.000\t18', refused: true, says: /แถว 2: จำนวนต้อง/, shows: ['Arabica coffee beans dark roast', 'ເມັດກາເຟອາຣາບິກາ', '1,250,000', '1,250,000.5', '25.000'], shot: 'long' }],
  ['a price with misplaced commas is refused: 25,00', { paste: 'Latte,25,00', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price with misplaced commas is refused: 25,0000', { paste: 'Latte,25,0000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price with misplaced commas is refused: 1.250,000', { paste: 'Latte,1.250,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price with misplaced commas is refused: 1,25,000', { paste: 'Latte,1,25,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price with misplaced commas is refused: 25,000,7up', { paste: 'Latte,25,000,7up', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['stock refused, a column is missing: Beans,g,2,000,15', { stock: true, paste: 'Beans,g,2,000,15', refused: true, says: /แถว 1: หน่วยต้อง/ }],
  ['stock refused, a column is missing: Milk,,2,000,15', { stock: true, paste: 'Milk,,2,000,15', refused: true, says: /แถว 1: หน่วยต้อง/ }],
  ['stock refused, a column is missing: Beans,,1,500,80', { stock: true, paste: 'Beans,,1,500,80', refused: true, says: /แถว 1: หน่วยต้อง/ }],
  ['stock refused, a column is missing: Beans,g,1,500,80', { stock: true, paste: 'Beans,g,1,500,80', refused: true, says: /แถว 1: หน่วยต้อง/ }],
  ['a price with half a kip is refused', { paste: 'Latte\t25.5', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['the Lao name goes along', { paste: 'Latte\t25000\tລາເຕ້', sent: [['Latte', 25000]], body: { product_name_lo: 'ລາເຕ້' } }],
  ['stock: unit and Lao name go along', { stock: true, paste: 'Milk,ນົມ,ml,2000,15', sent: [['Milk', 2000, 15]], body: { unit: 'ml', name_lo: 'ນົມ' } }],
  ['stock: pasting keeps the row already typed', { stock: true, typed: [['0-0', 'Tea'], ['0-3', '5'], ['0-4', '70']], paste: 'Milk,,ml,2000,15', sent: [['Tea', 5, 70], ['Milk', 2000, 15]] }],
  ['the server says why, in view', { paste: 'Broken\t9000', sent: [['Broken', 9000]], stays: 'Broken', then: async (page, ok) => ok('reason in view without scrolling', await inView(page.getByText('server says no'))) }],
  ['an error page still gives a reason', { paste: 'Page\t9000', sent: [['Page', 9000]], stays: 'Page', then: async (page, ok) => ok('a sentence, not undefined', await page.getByText(/Page: ระบบไม่ตอบ/).count() === 1) }],
  ['delete takes away that row, a reload keeps the rest', { paste: 'Latte\tx\nMocha\ty\nTea\tz', refused: true, then: async (page, ok) => {
    await page.getByRole('button', { name: 'ลบแถว 2' }).click()
    ok('row 2 is gone', await cell(page, '0-0') === 'Latte' && await cell(page, '1-0') === 'Tea' && await page.locator('tbody tr').count() === 2)
    await page.waitForTimeout(200); await page.reload(); await page.locator('[data-cell="1-0"]').waitFor()
    ok('kept after a reload', await cell(page, '1-0') === 'Tea' && await cell(page, '1-1') === 'z')
    ok('rows are numbered', (await page.locator('tbody tr td:first-child').allInnerTexts()).join() === '1,2')
    ok('every cell has its name above it', await page.locator('tbody tr:first-child td[data-label]').evaluateAll(a => a.length === 4 && a.every(e => getComputedStyle(e, '::before').content.length > 4)))
  } }],
  ['a price cut by a typing slip is refused: 25,,000', { paste: 'Latte,25,,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price cut by a typing slip is refused: 25,OOO', { paste: 'Latte,25,OOO', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price cut by a typing slip is refused: 1,250,,000', { paste: 'Latte,1,250,,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price cut by a typing slip is refused: 25000,000', { paste: 'Latte,25000,000', refused: true, says: /แถว 1: ราคาต้อง/ }],
  ['a price typed as 25 is refused', { typed: [['0-0', 'Latte'], ['0-1', '25']], refused: true, says: /แถว 1: ราคาต้องตั้งแต่ 1,000/ }],
  ['stock: naming the row does not answer the question', { stock: true, paste: ',,g,1,500', refused: true, then: async (page, ok) => {
    await page.locator('[data-cell="0-0"]').fill('Beans'); await page.locator('[data-cell="0-2"]').fill('kg')
    ok('still asked', await page.getByText(/แถว 1: Beans จำนวน 1/).isVisible() && await page.getByRole('button', { name: /^นำเข้า \d+ รายการ$/ }).isDisabled())
    await page.locator('[data-cell="0-3"]').fill('1500')
    ok('a corrected amount answers it', await page.getByRole('button', { name: /^นำเข้า \d+ รายการ$/ }).isEnabled())
  } }],
  ['stock: the question also with the kip sign', { stock: true, paste: 'Beans,,g,₭1,500', confirm: /แถว 1: Beans จำนวน ₭1 /, sent: [['Beans', 1, 500]] }],
  ['stock: a unit may start with a digit', { stock: true, paste: 'Milk,,1L,20,15000', sent: [['Milk', 20, 15000]], body: { unit: '1L' } }],
  ['stock: plain', { stock: true, paste: 'Beans, ເມັດ, g, 1000, 80', sent: [['Beans', 1000, 80]] }],
  ['stock: a comma nobody can place is refused', { stock: true, paste: 'Beans,ເມັດ,g,100,1,500', refused: true }],
]
await Promise.all([0, 1, 2, 3, 4, 5].map(async k => { for (let i = k; i < cases.length; i += 6) await run(...cases[i]) }))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
