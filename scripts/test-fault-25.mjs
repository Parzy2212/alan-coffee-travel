// Taking the last line off a bill also takes its discount and member off, so they do not reach the next guest;
// "put back" brings all of it back. Stub only, see pos-look-stub.mjs.
//   node scripts/test-fault-25.mjs [http://localhost:3191] [screenshot folder] [new | classic: only this look, to run both side by side]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3191', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !extra ? '' : `: ${extra}`}`); if (!ok) bad++ }
const CAKE = 'ครัวซองต์', FULL = '28,000', MEMBER = 'Test Customer', PHONE = { width: 390, height: 844 }
const browser = await launch()
const cases = []
const run = (...c) => { if (!process.argv[4] || process.argv[4] === c[0]) cases.push(c) }

async function runCase(look, name, steps, opts = {}) {
  const label = `${look} ${name}`, isNew = look === 'new', phone = opts.size === PHONE
  let x
  try {
    x = await openPos(browser, APP, { look, ...opts })
    const p = x.page, bill = isNew ? p.locator('aside') : p.locator('body')
    const settle = () => p.waitForTimeout(300)
    const button = n => bill.getByRole('button', { name: n, exact: true })
    const presets = { staff: /พนักงาน 15%/, own: /^(อื่น|ใส่จำนวนเอง)/ }
    const u = {
      p, x, settle, button, putBack: p.getByRole('button', { name: 'เอากลับมา', exact: true }),
      openBill: () => p.getByRole('button', { name: /^ดูบิล/ }).click(),
      add: async (what = CAKE) => {
        await p.locator(isNew ? 'main button' : 'button', { hasText: what }).first().click()
        if (what !== CAKE) await p.locator('button', { hasText: /เพิ่มลง(บิล|ตะกร้า)/ }).click()
        await settle()
      },
      bin: async (press = l => l.click()) => { await press(bill.getByRole('button', { name: isNew ? /^ลบ/ : 'ลบ', exact: !isNew }).first()); await settle() },
      minus: async () => { await button('ลดจำนวน').first().click(); await settle() },
      discount: async kind => {
        const b = bill.getByRole('button', { name: presets[kind] }).first()
        if (isNew && !await b.isVisible()) await button('ส่วนลด').click()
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
      lines: () => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').reduce((s, i) => s + i.qty, 0)),
      // the amount on the button in the bottom bar (phone), above the pay button (new look), on the pay button (classic)
      toPay: async () => (await (phone ? p.getByRole('button', { name: /^รับเงิน .*\d/ }) : isNew ? p.locator('aside b').last() : p.locator('button', { hasText: /ชำระเงิน/ }).first()).innerText()).match(/[\d,]{4,}/)?.[0],
      shot: n => SHOTS && p.screenshot({ path: `${SHOTS}/${look}-${n}.png` }),
      ok: (what, good, extra) => check(`${label}: ${what}`, good, extra),
      // the next guest: one item, full price, nobody's member
      nextIsClean: async (what = 'the next guest pays the full price, without the member') => {
        await u.add(); const pay = await u.toPay(), member = await u.hasMember()
        u.ok(what, pay === FULL && !member && await u.lines() === 1, `${pay}, member ${member}, lines ${await u.lines()}`)
      },
    }
    await steps(u)
    check(`${label}: finished`, !x.errors.length && !x.leaks.length, [...x.errors, ...x.leaks].join().slice(0, 300))
  } catch (e) { check(`${label}: finished`, false, String(e).slice(0, 600).replace(/\s+/g, ' ')) }
  await x?.context.close()
}

const practice = { storage: { pos_test_mode: new Date(Date.now() + 18e5).toISOString() } }
for (const look of ['new', 'classic']) {
  const GIVE = {
    '15%': u => u.discount('staff'),
    'a typed amount': async u => { await u.discount('own'); await u.amount.fill('3000'); await u.reason.fill('Late order') },
    'an amount over the cap': async u => { await u.discount('own'); await u.amount.fill('20000'); await u.amount.blur() },
    'a member': u => u.member(),
    'a member and 15%': async u => { await u.member(); await u.discount('staff') },
  }
  for (const [what, give] of Object.entries(GIVE)) run(look, `${what}, last line taken off with the bin`, async u => {
    await u.add(); await give(u); await u.settle(); const low = await u.toPay()
    u.ok('the discount was on the bill', low !== FULL, low); await u.shot(`${what.replace(/\W+/g, '-')}-1-given`)
    await u.bin(); u.ok('nobody is on the empty bill', !await u.hasMember()); await u.shot(`${what.replace(/\W+/g, '-')}-2-empty`)
    await u.nextIsClean(); await u.shot(`${what.replace(/\W+/g, '-')}-3-next`)
  })
  run(look, '15%, minus at quantity 1', async u => { await u.add(); await u.discount('staff'); await u.minus(); await u.nextIsClean() })
  run(look, 'own amount left empty', async u => {
    await u.add(); await u.discount('own'); await u.reason.fill('Old reason'); await u.bin(); await u.nextIsClean()
    if (!await u.amount.isVisible()) await u.discount('own')
    u.ok('no old reason in the box', await u.reason.inputValue() === '' && await u.amount.inputValue() === '')
  })
  run(look, 'two lines', async u => {
    await u.add(); await u.add('ชาดำเย็น'); await u.member(); await u.discount('staff'); const both = await u.toPay()
    await u.bin(); const one = await u.toPay()
    u.ok('one of two taken off: discount and member stay', both !== one && one !== '25,000' && await u.hasMember(), `${both} ${one}`)
    await u.bin(); u.ok('the bill is empty', await u.lines() === 0); await u.nextIsClean()
  })
  run(look, 'the bin pressed twice', async u => { await u.add(); await u.member(); await u.discount('staff'); await u.bin(l => l.dblclick()); u.ok('the bill is empty', await u.lines() === 0); await u.nextIsClean() })
  run(look, 'member picked before the first item', async u => { await u.member(); await u.add(); u.ok('the member and the lower price are on the bill', await u.hasMember() && await u.toPay() !== FULL, await u.toPay()) })
  run(look, 'the only drink changed with edit', async u => {
    await u.add('ชาดำเย็น'); await u.member(); await u.discount('staff'); const before = await u.toPay()
    await u.button('แก้ไข').first().click(); await u.p.locator('button', { hasText: /บันทึก|เพิ่มลง|อัปเดต|แก้ไขรายการ/ }).last().click(); await u.settle()
    u.ok('discount and member stay', await u.toPay() === before && await u.hasMember(), `${before} ${await u.toPay()}`)
  })
  run(look, 'no internet', async u => {
    await u.add(); await u.member(); await u.discount('staff'); await u.x.context.route(r => r.host === 'stub.localhost:54999', r => r.abort()); await u.x.context.setOffline(true)
    await u.bin(); await u.nextIsClean()
  })
  run(look, 'reload after the last line', async u => {
    await u.add(); await u.member(); await u.discount('staff'); await u.bin(); await u.p.reload(); await u.p.getByText(CAKE).first().waitFor({ timeout: 20000 })
    u.ok('the bill stays empty', await u.lines() === 0); await u.nextIsClean()
  })
  run(look, 'sold to the next guest', async u => {
    await u.add(); await u.member(); await u.discount('staff'); await u.bin(); await u.add()
    await u.p.keyboard.press('Control+p'); await u.p.getByRole('button', { name: look === 'new' ? 'QR โค้ด' : /QR/ }).first().click(); await u.settle(); await u.p.keyboard.press('Enter')
    for (let i = 0; i < 30 && !u.x.state.rpc.some(r => r.fn === 'checkout_order'); i++) await u.p.waitForTimeout(200)
    const a = u.x.state.rpc.find(r => r.fn === 'checkout_order')?.args
    u.ok('the bill that is sent has the full price, no discount, no member', a?.p_expected_total === 28000 && a.p_discount_lak === 0 && !a.p_customer_id && !JSON.stringify(a).includes(MEMBER), JSON.stringify(a))
  })
  run(look, 'practice line, then real sales', async u => {
    await u.add(); await u.member(); await u.discount('staff'); await u.bin(); await u.p.getByRole('button', { name: 'ปิดโหมดทดสอบ' }).first().click(); await u.settle()
    u.ok('nothing to put back', await u.putBack.count() === 0); await u.nextIsClean()
  }, practice)
}

run('new', 'put back', async u => {
  await u.add(); await u.member(); await u.discount('own'); await u.amount.fill('3000'); await u.reason.fill('Late order'); await u.settle(); const before = await u.toPay()
  const same = async () => await u.toPay() === before && await u.hasMember() && await u.amount.isVisible() && await u.amount.inputValue() === '3,000' && await u.reason.inputValue() === 'Late order' && await u.lines() === 1
  await u.bin(); await u.putBack.dblclick(); await u.settle(); await u.shot('put-back')
  u.ok('pressed twice: line, discount, reason and member are back once', await same(), `${before} ${await u.toPay()}, amount box ${await u.amount.isVisible()}`)
  await u.minus(); await u.putBack.click(); await u.settle(); u.ok('a second time too', await same())
  await u.bin(); await u.nextIsClean('taken off again: the next guest is clean'); u.ok('and the old line is no longer offered', await u.putBack.count() === 0)
})
run('new', 'put back one of two lines', async u => {
  await u.add(); await u.add('ชาดำเย็น'); await u.bin(); await u.member(); await u.discount('staff'); await u.putBack.click(); await u.settle()
  u.ok('what was picked meanwhile stays', await u.hasMember() && await u.lines() === 2 && await u.toPay() !== '53,000', await u.toPay())
})
run('new', 'next guest is a member', async u => {
  await u.add(); await u.discount('staff'); await u.bin(); await u.member()
  u.ok('the line of the guest before is no longer offered', await u.putBack.count() === 0); await u.add()
  u.ok('only the member discount counts', await u.hasMember() && await u.toPay() === '26,000', await u.toPay())
})
run('new', 'put back without internet', async u => {
  await u.add(); await u.member(); const before = await u.toPay(); await u.x.context.setOffline(true); await u.bin(); await u.putBack.click(); await u.settle()
  u.ok('the member and the price are back', await u.hasMember() && await u.toPay() === before, await u.toPay())
})
run('new', 'on a phone', async u => {
  await u.add(); await u.openBill(); await u.discount('staff'); await u.bin(); await u.shot('phone-empty')
  u.ok('"put back" is on the screen', await u.putBack.evaluate(e => { const r = e.getBoundingClientRect(); return r.height >= 44 && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }))
  await u.button('กลับไปเมนู').click(); await u.nextIsClean(); await u.shot('phone-next')
}, { size: PHONE, touch: true })

await Promise.all([1, 2, 3, 4].map(async () => { while (cases.length) await runCase(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
