// Held bills: one held for longer than 4 hours (a table that has not paid) stays on the list and can be brought back,
// and a bill held in practice mode never comes back as a real one, nor a real one as practice.
// Needs a production build with the stub address (see test-pos-look.mjs), no database.
//   node scripts/test-pos-held-bills.mjs [http://localhost:3160] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const MEMBER = 'e0000000-0000-4000-8000-000000000001' // the stub's customer
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const practice = () => ({ storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } })
const UI = {
  new: {
    add: p => p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(),
    hold: p => p.locator('aside').getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click(),
    save: async (p, name) => { const d = p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }); await d.getByLabel('ชื่อลูกค้า').fill(name); await d.getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click(); await d.waitFor({ state: 'detached' }) },
    list: p => p.getByRole('button', { name: /^เรียกบิลที่พักไว้/ }).click(),
    empty: async p => { await p.getByRole('button', { name: 'ล้างบิล', exact: true }).click(); await p.getByRole('button', { name: 'ยืนยัน', exact: true }).click() },
    inBill: p => p.locator('aside').getByText('ครัวซองต์'),
  },
  classic: {
    add: p => p.locator('button', { hasText: 'ครัวซองต์' }).first().click(),
    hold: p => p.locator('button', { hasText: /พักออเดอร์$/ }).click(),
    save: async (p, name) => { const box = p.getByPlaceholder('(ไม่บังคับ)'); await box.fill(name); await p.locator('button', { hasText: /^พักออเดอร์$/ }).last().click(); await box.waitFor({ state: 'detached' }) },
    list: p => p.locator('button', { hasText: /^📋 พัก/ }).first().click(),
    empty: async p => { await p.getByRole('button', { name: 'ล้าง', exact: true }).click(); await p.getByRole('button', { name: 'ยืนยัน', exact: true }).click() },
    inBill: p => p.getByText('ชำระเงิน 28,000 LAK'),
  },
}
const ended = p => p.getByRole('dialog', { name: 'โหมดทดสอบจบแล้ว' })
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
  await run('practice turned off by hand with a bill on screen', look, practice(), async (p, s) => {
    await holdOne(p, ui, 'Practice guest'); await ui.list(p); await back(p).click(); await ui.inBill(p).waitFor()
    await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click(); await ended(p).waitFor()
    await ended(p).getByRole('button', { name: 'ล้างบิล แล้วเริ่มขายจริง' }).click(); await ended(p).waitFor({ state: 'detached' })
    check(`${look}: the practice items are asked about and cleared`, await ui.inBill(p).count() === 0 && s.rpc.some(r => r.fn === 'pos_test_mode_stop'))
  })
  await run('practice turned on with a real bill on screen', look, {}, async (p, s) => {
    await ui.add(p); await ui.inBill(p).waitFor()
    if (look === 'new') { await p.getByRole('button', { name: 'ฝึกขาย / แจ้งปัญหา' }).click(); await p.getByRole('button', { name: 'เปิดโหมดทดสอบ' }).click() } else await p.locator('button', { hasText: 'TEST' }).click()
    await p.locator('input[type=password]').fill('1234'); await p.keyboard.press('Enter'); await p.getByText('ในบิลยังมีรายการ').waitFor()
    check(`${look}: practice mode does not start over a real bill`, !s.rpc.some(r => r.fn === 'pos_test_mode_start') && await ui.inBill(p).count() > 0)
  })
  if (look === 'new') await run('an item taken off before practice was turned on', look, {}, async (p, s) => {
    await ui.add(p); await p.locator('aside').getByRole('button', { name: /^ลบ/ }).first().click(); await p.getByRole('button', { name: 'เอากลับมา' }).waitFor()
    await p.getByRole('button', { name: 'ฝึกขาย / แจ้งปัญหา' }).click(); await p.getByRole('button', { name: 'เปิดโหมดทดสอบ' }).click()
    await p.locator('input[type=password]').fill('1234'); await p.keyboard.press('Enter'); await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().waitFor()
    check(`${look}: a real item cannot be put back into a practice bill`, s.rpc.some(r => r.fn === 'pos_test_mode_start') && await p.getByRole('button', { name: 'เอากลับมา' }).count() === 0)
  })
  await run('practice ends while a practice bill is being brought back', look, practice(), async (p, s, x) => {
    let reply; const held = new Promise(ok => { reply = ok })
    await holdOne(p, ui, 'Practice guest')
    await x.context.route(u => u.pathname.endsWith('/held_orders'), async r => { if (r.request().method() === 'DELETE') await held; await r.fallback() })
    await p.clock.install(); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 }); await ui.list(p); await back(p).waitFor()
    await p.clock.fastForward(await p.evaluate(() => Date.parse(localStorage.getItem('pos_test_mode')) - Date.now()) - 5000)
    const asked = p.waitForRequest(r => r.method() === 'DELETE'); await back(p).click(); await asked
    await ended(p).getByRole('button', { name: 'เริ่มขายจริง', exact: true }).click(); await ended(p).waitFor({ state: 'detached' })
    reply(); await ended(p).getByRole('button', { name: 'ล้างบิล แล้วเริ่มขายจริง' }).waitFor()
    check(`${look}: the late practice items are asked about again`, true)
  })
  await run('a reload in practice mode on a slow line', look, practice(), async (p, s, x) => {
    let reply; const held = new Promise(ok => { reply = ok })
    await x.context.route(u => u.pathname.endsWith('/shop_users'), async r => { await held; await r.fallback() })
    await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
    check(`${look}: practice mode shows before the shop is known`, await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).count() > 0); reply()
  })
  const table = u => u.pathname.endsWith('/held_orders')
  // the line drops while a bill is brought back: `taken` says whether the server had already deleted it
  const cartNames = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').map(i => `${i.qty}x${i.recipe.product_name}`).sort().join())
  const dropLine = async (p, s, x, taken) => {
    await ui.add(p); await ui.add(p)
    await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ชาดำเย็น' }).first().click(); await p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ }).click()
    const before = await cartNames(p); await ui.hold(p); await ui.save(p, 'Unpaid table'); await ui.list(p)
    const cut = async r => { if (r.request().method() !== 'DELETE') return r.fallback(); if (taken) s.held = []; await r.abort() }
    await x.context.route(table, cut); await back(p).click(); await p.getByText('เรียกคืนบิลไม่สำเร็จ').waitFor()
    await x.context.unroute(table, cut)
    return before
  }
  const reopen = async p => { await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 }); await ui.list(p) }
  await run('the reply is lost after the server took the bill', look, {}, async (p, s, x) => {
    const before = await dropLine(p, s, x, true); await reopen(p); await back(p).click()
    await p.getByText('ดูก่อนว่าเครื่องอื่นไม่ได้เรียกบิลนี้ไปแล้ว').waitFor(); if (SHOTS) await shot(p, 'held-lost-reply')
    check(`${look}: every item comes back after a reload`, before.includes('2xButter Croissant') && before.includes('1xBlack Tea') && await cartNames(p) === before, `${before} / ${await cartNames(p)}`)
    await reopen(p); await p.waitForTimeout(500)
    check(`${look}: and it is offered only once`, await back(p).count() === 0)
  })
  await run('a bill whose reply was lost is deleted', look, {}, async (p, s, x) => {
    await dropLine(p, s, x, true); await reopen(p); await back(p).waitFor()
    await p.locator(look === 'new' ? 'button[aria-label^="ลบ:"]' : 'button[title="ลบออเดอร์"]').click(); await back(p).waitFor({ state: 'detached' })
    check(`${look}: it goes without an error`, await p.getByText('ลบไม่ได้').count() === 0)
  })
  await run('the request never reached the server', look, {}, async (p, s, x) => {
    await dropLine(p, s, x, false); await reopen(p); await back(p).waitFor(); await p.waitForTimeout(500)
    s.held = []; await reopen(p); await p.waitForTimeout(500)
    check(`${look}: another tablet took it since: it is not offered here again`, await back(p).count() === 0)
  })
  // the bill is held, but the answer never arrives; the staff only see that it is not known
  const holdUnanswered = async (p, s, x) => {
    const lose = async r => {
      if (r.request().method() !== 'POST') return r.fallback()
      s.held.unshift({ created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 144e5).toISOString(), note: null, ...r.request().postDataJSON() }); await r.abort()
    }
    await x.context.route(table, lose); await ui.hold(p); const saved = ui.save(p, 'First guest')
    await p.getByText('ยังไม่รู้ว่าพักบิลแล้วหรือยัง').first().waitFor(); await x.context.unroute(table, lose)
    await p.keyboard.press('Escape'); await saved
  }
  await run('held again after the menu was loaded again', look, {}, async (p, s, x) => {
    const menu = u => u.pathname.endsWith('/recipes'), noMenu = r => r.abort()
    await x.context.route(menu, noMenu); await p.reload(); await p.getByText('โหลดเมนูจากระบบไม่ได้').first().waitFor({ timeout: 30000 })
    await ui.add(p); await holdUnanswered(p, s, x)
    await x.context.unroute(menu, noMenu); await p.getByText('โหลดเมนูจากระบบไม่ได้').first().waitFor({ state: 'detached', timeout: 30000 })
    await ui.hold(p); await ui.save(p, 'First guest'); await p.waitForTimeout(300)
    check(`${look}: it is held once`, s.held.length === 1 && await ui.inBill(p).count() === 0, `${s.held.length} held`)
  })
  await run('a practice bill held without an answer, then kept as a real one', look, practice(), async (p, s, x) => {
    await ui.add(p); await holdUnanswered(p, s, x)
    await p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click(); await ended(p).getByRole('button', { name: 'เก็บบิลนี้ไว้ เป็นบิลจริง' }).click(); await ended(p).waitFor({ state: 'detached' })
    await ui.hold(p); await ui.save(p, 'First guest'); await p.waitForTimeout(300)
    check(`${look}: the real bill is held as a real one`, s.held.some(h => h.note === null), JSON.stringify(s.held.map(h => h.note)))
  })
  await run('the next guest orders the same as one held without an answer', look, {}, async (p, s, x) => {
    await ui.add(p); await holdUnanswered(p, s, x)
    await ui.empty(p); await ui.inBill(p).first().waitFor({ state: 'detached' }); await ui.add(p); await ui.hold(p); await ui.save(p, 'Second guest'); await p.waitForTimeout(300)
    check(`${look}: both bills are held`, s.held.map(h => h.customer_name).sort().join() === 'First guest,Second guest', s.held.map(h => h.customer_name).join())
  })
  // the price the guest was told when the bill was put aside is the price when it comes back
  // the bold amount right above the pay button (new look), the amount on the pay button (classic)
  const toPay = async p => (await (look === 'new' ? p.locator('aside b').last() : p.locator('button', { hasText: /ชำระเงิน/ }).first()).innerText()).match(/[\d,]{4,}/)?.[0]
  const discount = (p, name) => look === 'new' ? p.locator('aside').getByRole('button', { name: 'ส่วนลด', exact: true }).click().then(() => p.locator('aside').getByRole('button', { name }).click()) : p.getByRole('button', { name }).click()
  const member = async p => {
    await p.keyboard.press('@'); const phone = look === 'new' ? p.getByLabel('เบอร์โทรลูกค้า') : p.getByPlaceholder(/เบอร์/).first()
    await phone.fill('02055550001'); await p.keyboard.press('Enter'); await p.locator('button', { hasText: 'Test Customer' }).last().click(); await phone.waitFor({ state: 'detached' })
  }
  const shown = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))
  for (const [what, give, reason] of [
    ['a 10% discount', p => discount(p, /โปรโมชัน|โปรโมชั่น/), null],
    ['a typed discount', async p => { await discount(p, /^(อื่น|ใส่จำนวนเอง)/); await p.getByPlaceholder('จำนวนเงิน').or(p.getByLabel('จำนวนเงิน')).first().fill('3000'); await p.getByPlaceholder(/เหตุผล/).or(p.getByLabel(/เหตุผล/)).first().fill('Late order') }, 'Late order'],
    ['a member', member, null],
  ]) await run(`${what} on a held bill`, look, {}, async (p, s) => {
    await ui.add(p); await give(p); await p.waitForTimeout(300)
    await ui.hold(p); await ui.save(p, 'Guest with discount'); const total = s.held[0].total_lak
    check(`${look}: ${what} lowers the bill that is held`, total < 28000, String(total))
    await ui.add(p); await p.waitForTimeout(300); check(`${look}: ${what} does not stay for the next guest`, await toPay(p) === '28,000'); await ui.empty(p)
    await ui.list(p); await back(p).click(); await ui.inBill(p).or(p.locator('button', { hasText: /ชำระเงิน/ })).first().waitFor(); await p.waitForTimeout(400)
    check(`${look}: ${what} is back with the bill, same total`, await toPay(p) === total.toLocaleString('en-US'), `held ${total}, back as ${await toPay(p)}`)
    if (what === 'a member') check(`${look}: only the member's number is kept with the bill`, JSON.stringify(s.writes.find(w => w.insert).insert.bill) === JSON.stringify({ discount: null, customer_id: MEMBER }), JSON.stringify(s.writes.find(w => w.insert).insert.bill))
    if (what === 'a member') check(`${look}: and the member is on the bill again`, (await shown(p)).includes('Test Customer'))
    if (reason) check(`${look}: with its reason`, await p.locator('input').evaluateAll((l, r) => l.some(i => i.value === r), reason))
    await shot(p, `held-${what.replace(/\W+/g, '-')}`)
  })
  await run('a discount given after a hold without an answer', look, {}, async (p, s, x) => {
    await ui.add(p); await holdUnanswered(p, s, x); await discount(p, /โปรโมชัน|โปรโมชั่น/); await ui.hold(p); await ui.save(p, 'First guest'); await p.waitForTimeout(300)
    check(`${look}: the bill with the discount is held, not taken for the one before`, s.held.some(h => h.total_lak < 28000), s.held.map(h => h.total_lak).join())
  })
  // the member is read again when the bill comes back
  const lookup = u => u.pathname.endsWith('/rpc/pos_customer_by_id')
  const answer = (x, status, body) => x.context.route(lookup, r => r.fulfill({ status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify(body) }))
  const holdMember = async (p, x, status, body) => { await ui.add(p); await member(p); await p.waitForTimeout(300); await ui.hold(p); await ui.save(p, 'Member bill'); await answer(x, status, body); await ui.list(p); await back(p).click() }
  await run('a member whose level changed meanwhile', look, {}, async (p, s, x) => {
    await holdMember(p, x, 200, { id: MEMBER, name: 'Renamed Member', vip_tier: 'regular', loyalty_points: 5 }); await ui.inBill(p).waitFor(); await p.waitForTimeout(300)
    check(`${look}: the bill has the member and level of now`, (await shown(p)).includes('Renamed Member') && await toPay(p) === '28,000', await toPay(p))
  })
  await run('the member cannot be read', look, {}, async (p, s, x) => {
    await holdMember(p, x, 500, { message: 'boom' }); await p.getByText('อ่านข้อมูลสมาชิกไม่ได้').waitFor()
    check(`${look}: the bill stays on hold`, s.held.length === 1 && !s.writes.some(w => w.delete))
    await x.context.unroute(lookup); await back(p).click(); await p.waitForTimeout(700); check(`${look}: and comes back with the member on the next try`, s.held.length === 0 && await toPay(p) === '26,000', await toPay(p))
  })
  await run('the line drops while the member is read', look, {}, async (p, s, x) => {
    await ui.add(p); await member(p); await p.waitForTimeout(300); await ui.hold(p); await ui.save(p, 'Member bill'); await x.context.route(lookup, r => r.abort()); await ui.list(p); await back(p).click()
    await p.getByText('อ่านข้อมูลสมาชิกไม่ได้').waitFor(); check(`${look}: the bill stays on hold without a line`, s.held.length === 1 && !s.writes.some(w => w.delete))
  })
  await run('a slow bring back', look, {}, async (p, s, x) => {
    await ui.add(p); await member(p); await p.waitForTimeout(300); await ui.hold(p); await ui.save(p, 'Member bill')
    let asked = 0, go; const wait = new Promise(r => { go = r }); await x.context.route(lookup, async r => { asked++; await wait; await r.fallback() })
    await ui.list(p); await back(p).dblclick(); await p.getByText('กำลังเรียกคืน…').waitFor(); await shot(p, 'held-coming-back')
    await p.keyboard.press('Escape'); await p.mouse.click(5, 400); await p.locator('button', { hasText: /^×$/ }).or(p.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true })).first().click(); await p.waitForTimeout(300)
    check(`${look}: the list cannot be closed over a bill that is on its way`, await p.getByText('กำลังเรียกคืน…').count() === 1)
    go(); await p.getByText('Member bill').waitFor({ state: 'detached' }); await p.waitForTimeout(400)
    check(`${look}: a double tap asks once, then the list closes by itself`, asked === 1 && s.held.length === 0 && await toPay(p) === '26,000' && await p.getByText('Member bill').count() === 0, `${asked} ${await toPay(p)}`)
  })
  await run('a member bill whose reply was lost', look, {}, async (p, s, x) => {
    await ui.add(p); await member(p); await p.waitForTimeout(300); await discount(p, /โปรโมชัน|โปรโมชั่น/); await p.waitForTimeout(300); const total = await toPay(p); await ui.hold(p); await ui.save(p, 'Member bill'); await ui.list(p)
    const cut = async r => { if (r.request().method() !== 'DELETE') return r.fallback(); s.held = []; await r.abort() }
    await x.context.route(table, cut); await back(p).click(); await p.getByText('เรียกคืนบิลไม่สำเร็จ').waitFor(); await x.context.unroute(table, cut)
    await reopen(p); await back(p).click(); await p.getByText('ดูก่อนว่าเครื่องอื่นไม่ได้เรียกบิลนี้ไปแล้ว').waitFor()
    check(`${look}: the copy on this device still has the discount and the member`, await toPay(p) === total && (await shown(p)).includes('Test Customer'), `${total} ${await toPay(p)}`)
  })
  await run('the member was deleted', look, {}, async (p, s, x) => {
    await holdMember(p, x, 200, null); await p.getByText('สมาชิกของบิลนี้ไม่อยู่ในระบบแล้ว').waitFor()
    check(`${look}: said first, the bill stays on hold`, s.held.length === 1 && !s.writes.some(w => w.delete)); await shot(p, 'held-no-member')
    await back(p).click(); await ui.inBill(p).waitFor(); check(`${look}: pressed again, it is back without the member`, s.held.length === 0 && await toPay(p) === '28,000', await toPay(p))
  })
  for (const old of [false, true]) await run(`a member picked on the empty till${old ? ', bill held before 134' : ''}`, look, {}, async (p, s) => {
    await holdOne(p, ui, 'No member'); await p.waitForTimeout(300); if (old) delete s.held[0].bill
    await member(p); await p.waitForTimeout(300); await ui.list(p); await back(p).click(); await ui.inBill(p).waitFor(); await p.waitForTimeout(300)
    check(`${look}: another guest's bill does not get that member${old ? ' (old bill)' : ''}`, await toPay(p) === '28,000' && !(await shown(p)).includes('Test Customer'), await toPay(p))
  })
  await run('a bill held before discounts were kept', look, {}, async (p, s) => {
    await holdOne(p, ui, 'Old bill'); delete s.held[0].bill; await ui.list(p); await back(p).click(); await ui.inBill(p).waitFor(); await p.waitForTimeout(300)
    check(`${look}: it comes back at its full price`, await toPay(p) === '28,000')
  })
  await run('bills held on another tablet', look, {}, async (p, s) => {
    const row = n => ({ id: `88888888-0000-4000-8000-${String(n).padStart(12, '0')}`, table_number: `${n}`, customer_name: null, note: 'practice', total_lak: 28000, created_at: new Date(Date.now() - n * 6e4).toISOString(), expires_at: new Date(Date.now() + 36e5).toISOString(), cart_items: [{ cartKey: 'k', recipe: { id: 'r', product_name: 'Butter Croissant' }, qty: 1 }] })
    s.held = Array.from({ length: 12 }, (_, i) => row(i + 1)); await ui.list(p); await p.getByText('โต๊ะ 12').waitFor()
    check(`${look}: they show when the list is opened`, true)
    await back(p).last().scrollIntoViewIfNeeded(); await back(p).last().click()
    const alert = p.getByText('บิลนี้พักไว้ตอนฝึก'); await alert.waitFor()
    check(`${look}: the reason is in sight at the bottom of a long list`, await alert.evaluate(el => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) }))
  })
}))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
