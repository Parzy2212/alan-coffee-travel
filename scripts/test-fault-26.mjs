// A bill keeps its table, name, discount and member when it is brought back and when the page is loaded again; without
// internet the held bills can still be read and the screen says what to do. Stub only, see pos-look-stub.mjs.
//   node scripts/test-fault-26.mjs [http://localhost:3192] [screenshot folder] [new | classic: only this look, to run both side by side]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3192', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !extra ? '' : `: ${extra}`}`); if (!ok) bad++ }
const CAKE = 'ครัวซองต์', FULL = '28,000', MEMBER = 'Test Customer', PHONE = { width: 390, height: 844 }
const NO_NET = 'คีย์รายการใหม่', NOT_HELD = 'ยังไม่ได้พักบิลนี้'
const browser = await launch()
const cases = []
const run = (...c) => { if (!process.argv[4] || process.argv[4] === c[0]) cases.push(c) }

const stubHost = a => a.host === 'stub.localhost:54999', noAnswer = r => r.abort()
function tools(look, x, p, phone, label) {
  const isNew = look === 'new', bill = isNew ? p.locator('aside') : p.locator('body')
  const settle = () => p.waitForTimeout(300)
  const soon = l => l.first().waitFor({ timeout: 2500 }).then(() => true, () => false)
  const value = l => l.first().inputValue({ timeout: 1500 }).catch(() => null)
  const beside = text => p.locator(`xpath=//div[normalize-space(text())="${text}"]/following-sibling::input`)
  const u = {
    p, x, s: x.state, settle, soon,
    ok: (what, good, extra) => check(`${label}: ${what}`, good, extra),
    shot: n => SHOTS && p.screenshot({ path: `${SHOTS}/${look}-${n}.png` }),
    ready: () => p.getByText(CAKE).first().waitFor({ timeout: 20000 }),
    reload: async () => { await p.reload(); await u.ready(); await settle() },
    add: async (what = CAKE) => {
      await p.locator(isNew ? 'main button' : 'button', { hasText: what }).first().click()
      if (what !== CAKE) {
        const confirm = p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)|^เลือกร้อน/ })
        await confirm.waitFor()
        // the new look adds a drink only after hot or iced was chosen
        if (await confirm.isDisabled()) await p.getByRole('dialog').getByRole('button', { name: /^เย็น/ }).click()
        await confirm.click()
      }
      await settle()
    },
    discount: async kind => {
      const b = bill.getByRole('button', { name: { promo: /โปรโมชัน|โปรโมชั่น/, own: /^(อื่น|ใส่จำนวนเอง)/ }[kind] }).first()
      if (isNew && !await b.isVisible()) await bill.getByRole('button', { name: 'ส่วนลด', exact: true }).click()
      await b.click(); await settle()
    },
    amount: p.getByPlaceholder('จำนวนเงิน').or(p.getByLabel('จำนวนเงิน')).first(),
    reason: p.getByPlaceholder(/เหตุผล/).or(p.getByLabel(/เหตุผล/)).first(),
    member: async () => {
      await p.keyboard.press('@'); const field = isNew ? p.getByLabel('เบอร์โทรลูกค้า') : p.getByPlaceholder(/เบอร์/).first()
      await field.fill('02055550001'); await p.keyboard.press('Enter'); await p.locator('button', { hasText: MEMBER }).last().click()
      await field.waitFor({ state: 'detached' }); await settle()
    },
    hasMember: async () => await p.getByText(MEMBER).filter({ visible: true }).count() > 0,
    toPay: async () => (await (phone ? p.getByRole('button', { name: /^รับเงิน .*\d/ }) : isNew ? p.locator('aside b').last() : p.locator('button', { hasText: /ชำระเงิน/ }).first()).innerText()).match(/[\d,]{4,}/)?.[0],
    lines: () => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').reduce((s, i) => s + i.qty, 0)),
    openHold: async () => { await p.keyboard.press('Control+h'); await u.holdTable.waitFor() },
    holdTable: isNew ? p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }).getByLabel('โต๊ะ') : p.getByPlaceholder('เช่น A1, B2'),
    holdName: isNew ? p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }).getByLabel('ชื่อลูกค้า') : p.getByPlaceholder('(ไม่บังคับ)'),
    holdOk: () => (isNew ? p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }).getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }) : p.locator('button', { hasText: /^พักออเดอร์$/ }).last()).click(),
    hold: async (table = 'T5', name = 'Noy') => {
      await u.openHold(); await u.holdTable.fill(table); await u.holdName.fill(name); await u.holdOk(); await u.holdTable.waitFor({ state: 'detached' }); await settle()
    },
    back: p.locator('button', { hasText: 'เรียกคืน' }),
    list: async () => { await p.keyboard.press('Control+l'); await settle() },
    recall: async (press = l => l.click()) => { await u.list(); await press(u.back.first()); await u.back.first().waitFor({ state: 'detached' }); await settle() },
    // the boxes in the payment window, opened by hand when they are folded away
    openPay: async () => {
      await p.keyboard.press('Control+p'); await p.getByRole('button', { name: isNew ? 'QR โค้ด' : /QR/ }).first().waitFor()
      u.unfolded = await u.payTable.count() > 0
      if (!u.unfolded) await p.getByRole('button', { name: isNew ? 'ชื่อ เบอร์โทร โต๊ะ หมายเหตุ' : /เพิ่มเติม/ }).first().click()
      await settle()
    },
    payTable: isNew ? p.getByLabel('โต๊ะ / ห้อง', { exact: true }) : beside('โต๊ะ'),
    payName: isNew ? p.getByLabel('ชื่อลูกค้า', { exact: true }) : beside('ชื่อลูกค้า'),
    closePay: async () => { await p.keyboard.press('Escape'); await settle() },
    label: async () => { await u.openPay(); const got = `${await value(u.payTable)}/${await value(u.payName)}`; return got },
    pay: async () => {
      await p.getByRole('button', { name: isNew ? 'QR โค้ด' : /QR/ }).first().click(); await settle(); await p.keyboard.press('Enter')
      for (let i = 0; i < 25 && !x.state.rpc.some(r => r.fn === 'checkout_order'); i++) await p.waitForTimeout(200)
      return x.state.rpc.findLast(r => r.fn === 'checkout_order')?.args
    },
    value,
    cutLine: () => x.context.route(stubHost, noAnswer),
    mendLine: () => x.context.unroute(stubHost, noAnswer),
    nextIsClean: async () => {
      await u.add(); const pay = await u.toPay(), member = await u.hasMember(), label = await u.label(); await u.closePay()
      u.ok('the next guest pays the full price, without member, table or name', pay === FULL && !member && label === '/', `${pay}, member ${member}, ${label}`)
    },
  }
  return u
}

async function runCase(look, name, steps, opts = {}) {
  const label = `${look} ${name}`
  let x
  try {
    x = await openPos(browser, APP, { look, ...opts })
    const u = tools(look, x, x.page, opts.size === PHONE, label)
    await steps(u)
    check(`${label}: finished`, !x.errors.length && !x.leaks.length, [...x.errors, ...x.leaks].join().slice(0, 300))
  } catch (e) { check(`${label}: finished`, false, String(e).slice(0, 600).replace(/\s+/g, ' ')) }
  await x?.context.close()
}

for (const look of ['new', 'classic']) {
  run(look, 'brought back and paid', async u => {
    await u.add(); await u.hold(); u.ok('the bill is held with its table', u.s.held[0]?.table_number === 'T5')
    await u.recall(); const label = await u.label(); await u.shot('1-pay')
    u.ok('table and name are in the payment window', label === 'T5/Noy', label); u.ok('and can be seen without opening more', u.unfolded)
    const a = await u.pay(); u.ok('and on the bill that is sent', a?.p_table_number === 'T5' && a?.p_customer_name === 'Noy' && a?.p_expected_total === 28000, JSON.stringify(a))
  })
  run(look, 'brought back and held again', async u => {
    await u.add(); await u.hold(); await u.recall(); await u.add('ชาดำเย็น'); await u.openHold(); await u.shot('2-hold-again')
    const got = `${await u.value(u.holdTable)}/${await u.value(u.holdName)}`; u.ok('table and name are filled in', got === 'T5/Noy', got)
    if (got === 'T5/Noy') { await u.holdOk(); await u.holdTable.waitFor({ state: 'detached' }); u.ok('one bill is held, with the table', u.s.held.length === 1 && u.s.held[0].table_number === 'T5' && u.s.held[0].cart_items.length === 2); await u.nextIsClean() }
  })
  run(look, 'brought back with everything, then a reload', async u => {
    await u.add(); await u.member(); await u.discount('promo'); const total = await u.toPay(); await u.hold(); await u.recall()
    u.ok('the discount came back', await u.toPay() === total && total !== FULL, `${total} ${await u.toPay()}`)
    await u.reload(); await u.shot('3-reload')
    u.ok('same total after the reload', await u.toPay() === total, `${total} ${await u.toPay()}`); u.ok('the member is still on the bill', await u.hasMember())
    await u.reload(); const label = await u.label(); u.ok('a second reload: table and name too', label === 'T5/Noy', label)
    const a = await u.pay(); u.ok('the bill that is sent has all of it', a?.p_table_number === 'T5' && !!a?.p_customer_id && a?.p_expected_total === Number(total.replace(',', '')), JSON.stringify(a))
  })
  run(look, 'never held, typed discount, then a reload', async u => {
    await u.add(); await u.discount('own'); await u.amount.fill('3000'); await u.reason.fill('Late order'); await u.settle(); const total = await u.toPay()
    await u.reload(); u.ok('same total', await u.toPay() === total && total !== FULL, `${total} ${await u.toPay()}`)
    u.ok('same reason', await u.value(u.reason) === 'Late order')
  })
  run(look, 'a reload while the internet is dead', async u => {
    await u.add(); await u.member(); await u.hold(); await u.recall(); const total = await u.toPay()
    await u.cutLine(); await u.reload(); await u.p.waitForTimeout(500)
    u.ok('same total and member', await u.toPay() === total && total !== FULL && await u.hasMember(), `${total} ${await u.toPay()}`)
  })
  run(look, 'sold, then the next guest', async u => {
    await u.add(); await u.discount('promo'); await u.hold(); await u.recall(); await u.openPay(); u.ok('it is sold', !!await u.pay())
    await u.p.waitForTimeout(600); await u.reload(); u.ok('the bill is empty', await u.lines() === 0); await u.nextIsClean()
  })
  run(look, 'cleared, then the next guest', async u => {
    await u.add(); await u.member(); await u.discount('promo'); await u.hold(); await u.recall()
    await u.p.getByRole('button', { name: look === 'new' ? 'ล้างบิล' : 'ล้าง', exact: true }).click(); await u.p.getByRole('button', { name: 'ยืนยัน', exact: true }).click(); await u.settle()
    await u.nextIsClean(); await u.reload(); u.ok('also after a reload', await u.toPay() === FULL && !await u.hasMember(), await u.toPay())
  })
  run(look, 'the last line taken off', async u => {
    await u.add(); await u.discount('promo'); await u.hold(); await u.recall()
    const bin = () => (look === 'new' ? u.p.locator('aside').getByRole('button', { name: /^ลบ/ }) : u.p.getByRole('button', { name: 'ลบ', exact: true })).first().click()
    await bin(); await u.settle()
    if (look === 'new') {
      await u.p.getByRole('button', { name: 'เอากลับมา', exact: true }).click(); await u.settle(); const label = await u.label(); await u.closePay()
      u.ok('put back: the table is back too', label === 'T5/Noy', label); await bin(); await u.settle()
    }
    await u.nextIsClean()
  })
  run(look, 'the table corrected in the payment window', async u => {
    await u.add(); await u.hold(); await u.recall(); await u.openPay(); await u.payTable.fill('T7'); await u.closePay()
    const label = await u.label(); u.ok('closed and opened again: the correction stays', label === 'T7/Noy', label); await u.closePay()
    await u.reload(); const a = (await u.openPay(), await u.pay()); u.ok('and it is what is sent', a?.p_table_number === 'T7', JSON.stringify(a))
  })
  run(look, 'bring back pressed twice', async u => {
    await u.add(); await u.hold(); await u.recall(l => l.dblclick()); u.ok('the items are there once', await u.lines() === 1)
    const label = await u.label(); u.ok('with the table', label === 'T5/Noy', label)
  })
  run(look, 'what is kept on the device is damaged', async u => {
    await u.add(); await u.p.evaluate(() => localStorage.setItem('pos_bill_extras', '{"discount":')); await u.reload()
    u.ok('the POS opens with the items', await u.lines() === 1 && await u.toPay() === FULL, await u.toPay())
  })
  run(look, 'the bill cleared from the page shown after a crash', async u => {
    await u.add(); await u.member(); await u.discount('promo'); await u.hold(); await u.recall()
    await u.p.evaluate(() => localStorage.removeItem('pos_cart')); await u.reload(); await u.nextIsClean()
  })
  run(look, 'bring back without internet', async u => {
    for (const w of [CAKE, 'ชาดำเย็น', 'โกโก้', 'ลาเต้', 'มัทฉะปั่น']) await u.add(w)
    await u.hold(); await u.cutLine(); await u.x.context.setOffline(true); await u.list(); await u.back.first().click()
    u.ok('it says what to do', await u.soon(u.p.getByRole('alert').getByText(NO_NET))); await u.shot('11-no-net')
    const text = await u.p.locator('body').innerText()
    u.ok('every item can be read', !text.includes('+2') && /หวาน/.test(text.split('พักไว้ตอน')[1] ?? '') && u.s.held.length === 1)
    u.ok('nothing came to the till', await u.lines() === 0)
    u.s.held = []; await u.mendLine(); await u.x.context.setOffline(false); await u.p.keyboard.press('Escape'); await u.settle(); await u.list(); await u.p.waitForTimeout(700)
    u.ok('taken by another tablet meanwhile: no ghost bill stays', await u.back.count() === 0)
  })
  run(look, 'a reload on Wi-Fi without internet', async u => {
    for (const w of [CAKE, 'ชาดำเย็น', 'โกโก้', 'ลาเต้']) await u.add(w)
    await u.hold(); await u.cutLine(); await u.reload(); await u.list()
    u.ok('the held bill can be read', await u.soon(u.p.getByText('Noy'))); await u.shot('12-dead-wifi')
    if (await u.back.count()) { await u.back.first().click(); u.ok('bring back says what to do', await u.soon(u.p.getByRole('alert').getByText(NO_NET))) }
    else u.ok('bring back says what to do', false, 'no bill on the list')
  })
  run(look, 'the internet drops right after a bill came back', async u => {
    await u.add(); await u.hold(); await u.x.context.route(a => stubHost(a) && a.pathname.endsWith('/held_orders'), r => r.request().method() === 'GET' ? r.abort() : r.fallback())
    await u.recall(); u.ok('the items are on the till', await u.lines() === 1 && u.s.held.length === 0)
    await u.cutLine(); await u.reload(); await u.list(); await u.p.waitForTimeout(700)
    u.ok('it is not on the held list as well', await u.back.count() === 0)
  })
  run(look, 'a member bill on Wi-Fi without internet', async u => {
    await u.add(); await u.member(); await u.hold(); await u.cutLine(); await u.list(); await u.back.first().click()
    u.ok('it says what to do', await u.soon(u.p.getByRole('alert').getByText(NO_NET))); u.ok('the bill is still held', u.s.held.length === 1)
  })
  run(look, 'hold without internet', async u => {
    await u.add(); await u.discount('promo'); await u.cutLine(); await u.x.context.setOffline(true); await u.openHold(); await u.holdTable.fill('T9'); await u.holdOk()
    u.ok('it says the bill is not held', await u.soon(u.p.getByRole('alert').getByText(NOT_HELD))); await u.shot('13-hold-no-net')
    u.ok('the items stay', await u.lines() === 1); await u.p.keyboard.press('Escape'); await u.settle()
    const label = await u.label(); u.ok('the table typed there goes with the payment', label === 'T9/', label); await u.closePay()
    await u.mendLine(); await u.x.context.setOffline(false); await u.p.waitForTimeout(500); await u.openHold(); await u.holdTable.fill('T9'); await u.holdOk(); await u.holdTable.waitFor({ state: 'detached' })
    u.ok('with internet again it is held once', u.s.held.length === 1 && u.s.held[0].table_number === 'T9' && u.s.held[0].total_lak < 28000)
  })
  run(look, 'hold without an answer, then without internet', async u => {
    await u.add(); await u.cutLine(); await u.openHold(); await u.holdTable.fill('T9'); await u.holdOk(); const unsure = u.p.getByText('ยังไม่รู้ว่าพักบิลแล้วหรือยัง')
    await unsure.first().waitFor(); await u.x.context.setOffline(true); await u.holdOk(); await u.settle()
    u.ok('it still says it is not known', await unsure.count() > 0 && await u.p.getByText(NOT_HELD).count() === 0)
  })
  run(look, 'the POS moves to another tab while a bill comes back', async u => {
    await u.add(); await u.member(); await u.discount('promo'); const total = await u.toPay(); await u.hold()
    let go; const wait = new Promise(r => { go = r })
    await u.x.context.route(a => a.pathname.endsWith('/held_orders'), async r => { if (r.request().method() === 'DELETE') await wait; await r.fallback() })
    const asked = u.p.waitForRequest(r => r.method() === 'DELETE'); await u.list(); await u.back.first().click(); await asked
    const p2 = await u.x.context.newPage(); p2.setDefaultTimeout(8000); await p2.goto(`${APP}/pos`, { timeout: 30000 })
    await p2.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }).click(); await p2.waitForTimeout(500); go()
    const v = tools(look, u.x, p2, false, `${look} the POS moves to another tab while a bill comes back`); await v.ready(); await v.settle()
    u.ok('the items are there', await v.lines() === 1); u.ok('same total and member', await v.toPay() === total && await v.hasMember(), `${total} ${await v.toPay()}`)
    const label = await v.label(); u.ok('table and name', label === 'T5/Noy', label)
  })
  run(look, 'on a phone', async u => {
    await u.add(); await u.hold(); await u.recall(); const label = await u.label(); await u.shot('15-phone')
    u.ok('table and name are in the payment window', label === 'T5/Noy', label)
    u.ok('the confirm button is on the screen and nothing is wider than it', await u.p.evaluate(() => {
      const r = [...document.querySelectorAll('button')].filter(b => /ยืนยัน|รับเงิน|ชำระ|รับชำระ/.test(b.innerText) && b.getBoundingClientRect().height > 0).at(-1)?.getBoundingClientRect()
      return !!r && r.bottom <= innerHeight && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth
    }))
  }, { size: PHONE, touch: true })
}

await Promise.all([1, 2, 3, 4].map(async () => { while (cases.length) await runCase(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
