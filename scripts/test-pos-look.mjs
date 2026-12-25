// The same sales in the classic and the new POS look must send the same checkout_order arguments.
//   npx next build (NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999), npx next start -p 3160
//   node scripts/test-pos-look.mjs [http://localhost:3160] [folder for the arguments of both looks]
import { deepStrictEqual } from 'node:assert'
import { writeFileSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', OUT = process.argv[3]
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

// How a cashier does each step in each look. Everything else in the test is shared.
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact })
const LOOKS = {
  classic: {
    add: (p, item) => p.locator('button', { hasText: item }).first().click(),
    option: (p, o) => p.locator('.cpopup-sheet button', { hasText: o }).first().click(),
    more: p => p.locator('.cpopup-sheet section', { hasText: 'จำนวน' }).first().getByRole('button', { name: '+' }).click(),
    shot: p => btn(p, 'เพิ่ม extra shot').click(),
    note: async (p, chip) => { await p.locator('.cpopup-sheet button', { hasText: 'หมายเหตุพิเศษ' }).click(); await btn(p, chip).click() },
    toBill: p => p.locator('button', { hasText: 'เพิ่มลงตะกร้า' }).click(),
    charge: p => p.locator('button', { hasText: /^ชำระเงิน/ }).click(),
    method: (p, m) => p.locator('button', { hasText: { cash: '💵 เงินสด', qr: '📱 QR Code', transfer: '🏦 โอนเงิน', split: '✂️ แยกบิล' }[m] }).first().click(),
    quick: (p, k) => btn(p, `${k}K`).click(), exact: p => btn(p, 'พอดี').click(),
    key: (p, k) => btn(p, k).last().click(),
    slip: (p, v) => p.getByPlaceholder('เช่น 4 ตัวท้ายของเลขอ้างอิง').fill(v),
    split: async (p, a, b) => { const f = p.locator('input[type=number]'); await f.nth(0).fill(a); await f.nth(1).fill(b) },
    extra: async (p, v) => { await p.locator('button', { hasText: 'ชื่อลูกค้า · เบอร์โทร' }).click(); await p.getByPlaceholder('(ไม่บังคับ)').fill(v.name); await p.getByPlaceholder('020xxxxxxx').fill(v.phone); await p.getByPlaceholder('A1').fill(v.table); await p.getByPlaceholder('หมายเหตุสำหรับร้าน...').fill(v.note) },
    pay: p => p.locator('button', { hasText: /^(ยืนยันชำระ|เห็นสลิปแล้ว)/ }).click(),
    pin: (p, v) => p.getByLabel('PIN ผู้จัดการสำหรับส่วนลด').fill(v),
    done: p => btn(p, 'ทำออเดอร์ใหม่').click(),
    discount: (p, d) => p.locator('button', { hasText: d }).click(),
    other: async (p, amt, why) => { await p.getByPlaceholder('จำนวนเงิน').fill(amt); await p.getByPlaceholder('เหตุผล...').fill(why); },
    customer: p => p.locator('button', { hasText: 'เลือกลูกค้า' }).click(),
    hold: async (p, table) => { await p.locator('button', { hasText: 'พักออเดอร์' }).click(); await p.getByPlaceholder('เช่น A1, B2').fill(table); await btn(p, 'พักออเดอร์').click() },
    resume: async p => { await p.locator('header button', { hasText: 'พัก' }).click(); await p.locator('button', { hasText: 'เรียกคืน' }).click() },
  },
  new: {
    add: (p, item) => p.locator('main button', { hasText: item }).first().click(),
    option: (p, o) => p.getByRole('dialog').locator('button', { hasText: o }).first().click(),
    more: p => btn(p, 'จำนวน: เพิ่มจำนวน').click(),
    shot: p => btn(p, 'เพิ่มช็อต: เพิ่มจำนวน').click(),
    note: async (p, chip) => { await btn(p, 'หมายเหตุ (ไม่บังคับ)').click(); await btn(p, chip).click() },
    toBill: p => p.locator('button', { hasText: 'เพิ่มลงบิล' }).click(),
    charge: p => p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click(),
    method: (p, m) => p.getByRole('dialog').getByRole('button', { name: { cash: 'เงินสด', qr: 'QR โค้ด', transfer: 'โอน', split: 'จ่ายสองแบบ' }[m], exact: true }).click(),
    quick: (p, k) => btn(p, `${k},000`).click(), exact: p => btn(p, 'พอดี').click(),
    key: (p, k) => p.getByRole('dialog').getByRole('button', { name: k, exact: true }).click(),
    slip: (p, v) => p.getByLabel('เลขอ้างอิงสลิป (ไม่บังคับ)').fill(v),
    split: async (p, a, b) => { const f = p.locator('input[type=number]'); await f.nth(0).fill(a); await f.nth(1).fill(b) },
    extra: async (p, v) => { await btn(p, 'ชื่อ เบอร์โทร โต๊ะ หมายเหตุ').click(); await p.getByLabel('ชื่อลูกค้า').fill(v.name); await p.getByLabel('เบอร์โทร').fill(v.phone); await p.getByLabel('โต๊ะ / ห้อง').fill(v.table); await p.getByLabel('หมายเหตุ', { exact: true }).fill(v.note) },
    pay: p => p.getByRole('dialog').locator('button', { hasText: /^(รับเงินแล้ว|เงินเข้าแล้ว)/ }).click(),
    pin: (p, v) => p.getByPlaceholder('PIN ผู้จัดการ').fill(v),
    done: p => btn(p, 'บิลใหม่').click(),
    discount: async (p, d) => { await btn(p, 'ส่วนลด').click(); await p.locator('aside button', { hasText: d === 'อื่นๆ' ? 'ใส่จำนวนเอง' : d }).click() },
    other: async (p, amt, why) => { await p.getByPlaceholder('จำนวนเงิน').fill(amt); await p.getByPlaceholder('เหตุผล').fill(why) },
    customer: p => p.locator('aside').getByRole('button', { name: 'ลูกค้า', exact: true }).click(),
    hold: async (p, table) => { await btn(p, 'พักบิลนี้ไว้').click(); await p.getByLabel('โต๊ะ / ห้อง').fill(table); await p.getByRole('dialog').getByRole('button', { name: 'พักบิลนี้ไว้' }).click() },
    resume: async p => { await p.locator('header button', { hasText: 'บิลที่พัก' }).click(); await btn(p, 'เรียกคืน').click() },
  },
}

async function sales(browser, look) {
  const { context, page: p, state, errors } = await openPos(browser, APP, { look })
  const ui = LOOKS[look], bills = {}
  const sent = () => state.rpc.filter(r => r.fn === 'checkout_order')
  // the bill id and the clock differ on every run; everything else must match
  const clean = a => { const { p_client_uuid, p_created_at, ...rest } = a; return { ...rest, has_id: /^[0-9a-f-]{36}$/.test(p_client_uuid), has_time: p_created_at !== undefined } }
  async function finish(name) {
    const before = sent().length
    await ui.pay(p); await ui.done(p)
    const got = sent().slice(before)
    if (got.length !== 1) throw new Error(`${name}: ${got.length} checkout calls`)
    bills[name] = clean(got[0].args)
  }
  const teaToBill = async () => { await ui.add(p, 'ชาดำเย็น'); await ui.option(p, 'เย็น'); await ui.toBill(p) }

  // cash: hot/iced price, sweetness, shot, quantity, note, item without options, typed amount
  await ui.add(p, 'อเมริกาโน่'); await ui.option(p, 'เย็น'); await ui.option(p, 'หวานน้อย'); await ui.more(p); await ui.shot(p); await ui.note(p, 'ห่อแยก'); await ui.toBill(p)
  await ui.add(p, 'ครัวซองต์'); await ui.charge(p)
  for (const k of ['1', '5', '0', '00', '0']) await ui.key(p, k)
  await finish('cash')
  await teaToBill(); await ui.charge(p); await ui.quick(p, 50); await ui.exact(p); await finish('cash exact')
  await teaToBill(); await ui.charge(p); await ui.method(p, 'qr'); await ui.slip(p, '9876'); await finish('qr')
  await teaToBill(); await ui.charge(p); await ui.method(p, 'split'); await ui.split(p, '20000', '10000'); await finish('split')
  await teaToBill(); await ui.hold(p, 'T7'); await p.waitForFunction(() => localStorage.getItem('pos_cart') === '[]')
  bills['held bill'] = state.writes.at(-1).insert && (({ id, created_at, expires_at, ...r }) => r)(state.writes.at(-1).insert)
  await ui.resume(p); await ui.charge(p); await ui.method(p, 'transfer'); await p.locator('button', { hasText: 'Second Bank' }).click(); await finish('hold, resume, transfer')
  await teaToBill(); await ui.discount(p, 'บัตรพนักงาน'); await ui.charge(p); await ui.exact(p); await finish('discount 15%')
  await teaToBill(); await ui.discount(p, 'อื่นๆ'); await ui.other(p, '10000', 'แก้วแตก'); await ui.charge(p); await ui.pin(p, '1234'); await ui.exact(p); await finish('discount over the cap with PIN')
  bills['PIN approval'] = (({ p_client_uuid, ...r }) => r)(state.rpc.find(r => r.fn === 'pos_discount_approve').args)
  await teaToBill(); await ui.customer(p); await p.getByLabel('เบอร์โทรลูกค้า').fill('02055550001'); await p.keyboard.press('Enter'); await p.locator('button', { hasText: 'Test Customer' }).last().click()
  await ui.charge(p); await ui.quick(p, 100); await finish('VIP customer')
  await teaToBill(); await ui.charge(p); await ui.extra(p, { name: 'New Guest', phone: '02077770000', table: 'B2', note: 'รอ 5 นาที' }); await ui.exact(p); await finish('name, phone, table, note')

  // offline: saved on the device, sent by itself when the internet is back
  const before = sent().length
  await teaToBill(); await context.setOffline(true); await ui.charge(p); await ui.exact(p); await ui.pay(p); await ui.done(p)
  check(`${look}: offline bill is not sent yet`, sent().length === before)
  await context.setOffline(false)
  await p.waitForFunction(() => true); for (let i = 0; i < 40 && sent().length === before; i++) await p.waitForTimeout(500)
  bills.offline = clean(sent().at(-1).args)
  check(`${look}: offline bill sent once when back online`, sent().length === before + 1)
  // server answers 503: same path as no internet
  state.down = true
  await teaToBill(); await ui.charge(p); await ui.exact(p); await ui.pay(p); await ui.done(p); state.down = false
  const n = sent().length; await p.evaluate(() => window.dispatchEvent(new Event('alan:replay-offline-queue'))); for (let i = 0; i < 40 && sent().length === n; i++) await p.waitForTimeout(500)
  check(`${look}: bill sold while the server was down is sent once`, sent().length === n + 1)
  bills['server down'] = clean(sent().at(-1).args)
  check(`${look}: no page errors, nothing asked that the stub does not know`, !errors.length && !state.unknown.length, [...errors, ...state.unknown].join())
  await context.close()
  return bills
}

const browser = await launch()
const [classic, fresh] = await Promise.all(['classic', 'new'].map(l => sales(browser, l).catch(e => { check(`${l}: all sales done`, false, String(e).slice(0, 600)); return {} })))
for (const name of new Set([...Object.keys(classic), ...Object.keys(fresh)])) {
  let same = true, why = ''
  try { deepStrictEqual(fresh[name], classic[name]) } catch (e) { same = false; why = e.message.slice(0, 500) }
  check(`same arguments: ${name}`, same && !!classic[name], why)
}
if (OUT) for (const [l, b] of [['classic', classic], ['new', fresh]]) writeFileSync(`${OUT}/rpc-${l}.json`, JSON.stringify(b, null, 1))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
