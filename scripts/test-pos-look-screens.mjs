// New POS look: every function reachable, shortcuts, contrast 4.5:1, touch targets 44px, three languages, no
// sideways scroll. Shop data is made up (pos-look-stub.mjs).
//   node scripts/test-pos-look-screens.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const PC = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 }
const browser = await launch()

async function look(x, name, { shot = true, lang } = {}) {
  await x.page.waitForTimeout(250)
  if (SHOTS && shot) await x.page.screenshot({ path: `${SHOTS}/${name}.png` })
  const a = await x.page.evaluate(audit)
  check(`${name}: contrast 4.5:1`, !a.contrast.length, a.contrast.join(' | '))
  check(`${name}: 44px targets`, !a.small.length, a.small.join(' | '))
  check(`${name}: words stay inside their button`, !a.spill.length, a.spill.join(' | '))
  check(`${name}: no sideways scroll`, !a.wide)
  if (lang && lang !== 'th') check(`${name}: no Thai left`, !a.thai.length, a.thai.join(' | '))
}
const b = (p, name) => p.getByRole('button', { name, exact: true })
const open = o => openPos(browser, APP, { look: 'new', ...o })

async function pc() {
  const x = await open({ size: PC }), { page: p, state } = x
  await look(x, 'pc-1-empty', { shot: false })
  await p.locator('main button', { hasText: 'อเมริกาโน่' }).first().click(); await look(x, 'pc-2-options')
  check('a new Americano: nobody chose hot or iced yet, so it cannot be added', await p.getByRole('dialog').getByRole('button', { name: 'เลือกร้อนหรือเย็นก่อน' }).isDisabled() && await p.getByRole('dialog').getByRole('button', { name: /^(ร้อน|เย็น)/, pressed: true }).count() === 0)
  await p.getByRole('dialog').getByRole('button', { name: /^เย็น/ }).click(); await b(p, 'จำนวน: เพิ่มจำนวน').click(); await p.locator('button', { hasText: 'เพิ่มลงบิล' }).click()
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await look(x, 'pc-1-sell')
  check('price 0 is shown as today (0), never 00,000', !(await p.locator('body').innerText()).includes('00,000\n00,000') && await p.locator('main button', { hasText: 'เมนูใหม่ยังไม่มีราคา' }).first().innerText().then(t => /\n0$/.test(t.trim())))
  // cart line
  await b(p, 'ลดจำนวน').first().click(); check('minus', (await p.locator('aside').innerText()).includes('2 รายการ'))
  await b(p, 'เพิ่มจำนวน').first().click(); check('plus', (await p.locator('aside').innerText()).includes('3 รายการ'))
  await b(p, 'แก้ไข').first().click(); await p.getByRole('dialog').locator('button', { hasText: 'ไม่หวาน' }).click(); await p.locator('button', { hasText: 'บันทึกที่แก้' }).click(); check('edit line', (await p.locator('aside').innerText()).includes('ไม่หวาน'))
  // categories, sub category, search, pin
  await p.locator('nav').getByRole('button', { name: 'Coffee' }).click(); check('category', !await p.locator('main button', { hasText: 'ครัวซองต์' }).first().isVisible())
  await b(p, 'Hot coffee').click(); check('sub category (empty) says so', await p.getByText('ไม่มีรายการในหมวดนี้').isVisible())
  await p.locator('nav').getByRole('button', { name: 'ทั้งหมด' }).click()
  await p.getByLabel('ค้นหาเมนู (กด /)').fill('latte'); check('search', await p.locator('main button[aria-pressed]', { hasText: '' }).count() > 0 && await p.locator('main').getByText('ลาเต้').isVisible() && !await p.locator('main').getByText('ชาดำเย็น').isVisible())
  await b(p, 'ล้างคำค้น').click()
  await b(p, 'ปักหมุดไว้บนสุด: ชานมเย็น').click(); check('pin goes first', (await p.locator('main [class*=itemMain]').first().innerText()).includes('ชานมเย็น')); await b(p, 'เลิกปักหมุด: ชานมเย็น').click()
  // discount, customer
  await b(p, 'ส่วนลด').click(); await p.locator('aside button', { hasText: 'ใส่จำนวนเอง' }).click(); await p.getByPlaceholder('จำนวนเงิน').fill('30000'); await p.getByPlaceholder('เหตุผล').fill('ทดสอบ')
  await look(x, 'pc-3-discount'); check('discount over the cap warns', await p.getByText(/เกินเพดาน/).isVisible())
  await p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click(); await b(p, 'พอดี').click()
  await look(x, 'pc-4-cash'); check('manager PIN field', await p.getByPlaceholder('PIN ผู้จัดการ').isVisible())
  await p.getByPlaceholder('PIN ผู้จัดการ').fill('9999'); await p.locator('button', { hasText: /^รับเงินแล้ว/ }).click(); await p.getByText('PIN ผู้จัดการไม่ถูกต้อง').waitFor(); check('wrong manager PIN: no bill', !state.rpc.some(r => r.fn === 'checkout_order'))
  await b(p, 'QR โค้ด').click(); await p.getByText('02000000').waitFor(); await look(x, 'pc-5-qr')
  await p.getByRole('dialog').getByRole('button', { name: 'โอน', exact: true }).click(); await look(x, 'pc-6-transfer', { shot: false })
  await b(p, 'จ่ายสองแบบ').click(); await b(p, 'แบ่งครึ่ง').click(); await b(p, 'ชื่อ เบอร์โทร โต๊ะ หมายเหตุ').click(); await look(x, 'pc-7-split')
  await p.keyboard.press('Escape'); check('Esc closes payment', !await p.getByRole('dialog').count())
  // clear bill asks first
  await b(p, 'ล้างบิล').click(); await b(p, 'ยกเลิก').click(); check('clear bill can be cancelled', (await p.locator('aside').innerText()).includes('3 รายการ'))
  // a line taken off by mistake comes back as it was, until the bill is changed in another way
  const lines = () => p.locator('aside').innerText(), whole = await lines(), bin = p.locator('aside').getByRole('button', { name: 'ลบ', exact: true })
  await bin.first().click(); check('bin takes the line off', await b(p, 'เอากลับมา').isVisible() && await lines() !== whole); await look(x, 'pc-17-put-back')
  await b(p, 'เอากลับมา').click(); check('put back: the bill is as before', await lines() === whole, await lines())
  await bin.first().click(); await p.locator('aside').getByRole('button', { name: 'เพิ่มจำนวน', exact: true }).first().click(); check('after another change nothing can be put back', !await b(p, 'เอากลับมา').isVisible())
  await b(p, 'ล้างบิล').click(); await b(p, 'ยืนยัน').click(); check('clear bill', await p.getByText('ยังไม่มีรายการ').first().isVisible())
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); check('the next bill starts without the old discount', !/−|ลด /.test(await p.locator('aside').innerText()), await p.locator('aside').innerText()); await b(p, 'ล้างบิล').click(); await b(p, 'ยืนยัน').click()
  // keyboard: digit adds, Space pays, the digits are the money received, Enter confirms
  await p.locator('body').click({ position: { x: 5, y: 5 } })
  await p.keyboard.press('3'); await p.keyboard.press('Space'); await p.keyboard.type('100000'); check('keys 3, Space, 100000', await p.locator('button', { hasText: 'รับเงินแล้ว ทอน 72,000' }).isVisible())
  await p.keyboard.press('Enter'); await b(p, 'บิลใหม่').waitFor(); await look(x, 'pc-8-done'); await b(p, 'บิลใหม่').click()
  await p.keyboard.press('/'); check('/ goes to search', await p.evaluate(() => document.activeElement.tagName) === 'INPUT'); await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement.blur())
  await p.keyboard.press('F1'); check('F1 shortcuts', await p.locator('body').innerText().then(t => /คีย์ลัด|Shortcut|ปุ่มลัด/i.test(t))); await p.keyboard.press('Escape')
  await p.keyboard.press('@'); check('@ customer', await p.getByLabel('เบอร์โทรลูกค้า').isVisible()); await p.keyboard.press('Escape')
  await p.keyboard.press('3'); await p.keyboard.press('Control+h'); await p.getByLabel('โต๊ะ / ห้อง').fill('T1'); await look(x, 'pc-9-hold', { shot: false }); await p.getByRole('dialog').getByRole('button', { name: 'พักบิลนี้ไว้' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' })
  await p.keyboard.press('Control+l'); await b(p, 'เรียกคืน').waitFor(); await look(x, 'pc-10-held'); await p.getByRole('button', { name: /^ลบ:/ }).click(); await b(p, 'เก็บไว้').click(); check('deleting a held bill asks first', await b(p, 'เรียกคืน').isVisible()); await p.getByRole('button', { name: /^ลบ:/ }).click(); await look(x, 'pc-10-held-ask'); await b(p, 'ลบเลย').click(); await p.getByText('ยังไม่มีบิลที่พักไว้').waitFor(); check('delete held bill', !state.held.length); await p.keyboard.press('Escape')
  // queue and today's bills
  await p.locator('header button', { hasText: 'คิว' }).click(); await look(x, 'pc-11-drawer')
  await b(p, 'เริ่มทำ').click(); await b(p, 'พร้อม').click(); await b(p, 'ลูกค้ารับแล้ว').click(); await p.getByText('ยังไม่มีคิว').waitFor(); check('queue: start, ready, collected', state.rpc.filter(r => r.fn === 'update_queue_status').map(r => r.args.p_status).join() === 'making,ready,collected')
  const printed = await p.evaluate(() => window.__prints); await p.getByRole('button', { name: /พิมพ์บิล/ }).click(); await p.waitForFunction(n => window.__prints > n, printed); check('print again', !await p.getByText('พิมพ์ใบเสร็จไม่สำเร็จ').isVisible())
  await b(p, 'ยกเลิกบิล').click(); await p.getByPlaceholder('เหตุผล (จำเป็น)').fill('ทดสอบ'); await p.getByPlaceholder('PIN ผู้จัดการ').fill('1234'); await look(x, 'pc-12-void', { shot: false })
  await p.keyboard.press('Escape'); check('Esc closes only the cancel box', await p.getByText('บิลวันนี้').isVisible() && !state.rpc.some(r => r.fn === 'void_order_with_approval'))
  await b(p, 'ยกเลิกบิล').click(); await p.getByPlaceholder('เหตุผล (จำเป็น)').fill('ทดสอบ'); await p.getByPlaceholder('PIN ผู้จัดการ').fill('1234'); await p.getByRole('dialog').last().getByRole('button', { name: 'ยกเลิกบิล', exact: true }).click(); await p.getByText('ยกเลิกแล้ว').waitFor(); check('cancel bill', true)
  await p.keyboard.press('Escape')
  // popups the POS shortcuts do not know: keys must not sell behind them, focus stays inside and comes back
  await p.keyboard.press('3'); const bill = () => p.locator('aside').innerText(), one = await bill()
  for (const [name, open] of [['menu', () => b(p, 'เพิ่มเติม').click()], ['leave', async () => { await b(p, 'เพิ่มเติม').click(); await p.getByRole('dialog').getByRole('button', { name: /พนักงานขาย/ }).click() }]]) {
    await open(); check(`${name}: focus is inside`, await p.evaluate(() => !!document.activeElement.closest('[role=dialog]')))
    for (const k of ['Space', '3', 'Control+p', '@']) await p.keyboard.press(k)
    for (let i = 0; i < 14; i++) await p.keyboard.press('Tab'); check(`${name}: Tab stays inside`, await p.evaluate(() => !!document.activeElement.closest('[role=dialog]')))
    check(`${name}: no shortcut runs behind it`, await bill() === one && await p.getByRole('dialog').count() === (name === 'leave' ? 2 : 1))
    if (name === 'leave') { await p.keyboard.press('Escape'); check('leave: Esc closes the question first, the drawer stays', await p.getByRole('dialog').count() === 1) }
    await p.keyboard.press('Escape'); check(`${name}: Esc closes it, focus goes back`, !await p.getByRole('dialog').count() && await p.evaluate(() => !!document.activeElement.closest('header')))
  }
  await b(p, 'เพิ่มเติม').click(); await p.keyboard.press('Tab'); await p.keyboard.press('Space'); check('menu: Space presses the button (close), not payment', await p.getByRole('dialog').count() === 0)
  await b(p, 'ล้างบิล').click(); await b(p, 'ยืนยัน').click()
  // more menu
  const more = async name => { await b(p, 'เพิ่มเติม').click(); if (name) await p.getByRole('dialog').getByRole('button', { name }).click() }
  await more(); await look(x, 'pc-13-more'); await p.keyboard.press('Escape'); check('Esc closes the menu', !await p.getByRole('dialog').count())
  await more(); check('back office (owner)', await p.getByRole('dialog').getByRole('link', { name: 'ดูรายได้ / หลังร้าน' }).getAttribute('href') === '/cafe'); await p.keyboard.press('Escape')
  await more('เปิดโหมดทดสอบ'); await p.locator('input[type=password]').fill('1234'); await p.keyboard.press('Enter'); await p.getByText('ห้ามรับเงินจริง').waitFor(); check('test mode on', true); await look(x, 'pc-14-testmode', { shot: false })
  await more('ปิดโหมดทดสอบ'); await p.getByText('ห้ามรับเงินจริง').waitFor({ state: 'detached' }); check('test mode off', true)
  await more('นับเงิน เปิด/ปิดกะ'); await p.waitForTimeout(400); check('shift window', state.rpc.some(r => r.fn === 'cash_session_state')); await look(x, 'pc-15-shift', { shot: false }); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
  await p.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => { window.__asked = 1 }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e) })
  await more('ติดตั้งแอป'); await look(x, 'pc-16-install'); await p.keyboard.press('3'); await b(p, 'ติดตั้งในเครื่องนี้').click(); check('install app', await p.evaluate(() => window.__asked === 1))
  await p.getByText('ติดตั้งแล้ว').waitFor(); await p.keyboard.press('Escape'); check('install window: Esc closes it and no key went to the bill behind it', !await p.getByRole('dialog').count() && await p.locator('main button', { hasText: 'อเมริกาโน่' }).first().isVisible())
  // switch back to the classic look and forth, bill kept
  await p.keyboard.press('3'); await more('ตั้งค่าเครื่องนี้'); await p.getByRole('button', { name: 'แบบเดิม' }).click(); if (SHOTS) await p.screenshot({ path: `${SHOTS}/settings-switch.png` }); await p.getByRole('button', { name: 'บันทึก' }).click()
  check('switch to classic keeps the bill', await p.locator('button', { hasText: 'ชำระเงิน 28,000 LAK' }).isVisible()); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor(); check('choice is remembered', await p.locator('button', { hasText: 'ชำระเงิน 28,000 LAK' }).isVisible())
  // clock out
  await p.evaluate(() => localStorage.setItem('pos_look', 'new')); await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
  await more(/พนักงานขาย/); await look(x, 'pc-15-leave', { shot: false }); await b(p, 'ยืนยัน').click(); await b(p, 'ลืม PIN?').waitFor(); check('clock out shows the PIN pad', state.rpc.some(r => r.fn === 'pos_shift_end'))
  for (const k of '9999') await p.keyboard.press(k); await p.getByText('PIN ไม่ถูกต้อง').waitFor(); await p.waitForTimeout(1000); await look(x, 'pc-16-pin')
  await b(p, 'ลืม PIN?').click(); await b(p, 'เข้าใจแล้ว').click(); for (const k of '1234') await b(p, k).click(); await b(p, 'ลืม PIN?').waitFor({ state: 'detached' }); await p.getByText('สวัสดี พนักงานขาย').waitFor({ state: 'detached' }); await more(); check('PIN clocks in', await p.getByRole('dialog').getByRole('button', { name: /พนักงานขาย/ }).isVisible()); await p.keyboard.press('Escape')
  // menu cannot load: message, retry, sells from the saved copy
  state.down = true; await p.reload(); await p.getByText(/โหลดเมนูจากระบบไม่ได้/).waitFor({ timeout: 16000 /* the database client asks again for 7 s first */ }); check('menu problem shown, saved menu used', await p.getByText('ครัวซองต์').first().isVisible()); state.down = false; await b(p, 'ลองใหม่').first().click(); await p.getByText(/โหลดเมนูจากระบบไม่ได้/).waitFor({ state: 'detached' }); check('retry loads the menu', true)
  check('pc: no page errors', !x.errors.length && !state.unknown.length, [...x.errors, ...state.unknown].join())
}
// the QR is drawn on this device: the account number goes to no other website, and it works offline
async function ownQr() {
  for (const lookName of ['new', 'classic']) {
    const x = await open({ size: PC, qrNumber: '000111222333', look: lookName }), { page: p } = x, outside = []
    p.on('request', r => { if (r.url().includes('000111222333') || r.url().includes('qrserver')) outside.push(r.url()) })
    await p.locator('button', { hasText: 'ครัวซองต์' }).first().click(); await p.getByRole('button', { name: lookName === 'new' ? 'รับเงิน' : /ชำระเงิน/ }).first().click()
    await p.locator('button', { hasText: 'QR' }).first().click(); await p.locator('svg[aria-label^="QR"]').waitFor()
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/pc-19-qr-${lookName}.png` })
    check(`${lookName}: QR drawn here, nothing sent outside`, outside.length === 0, outside[0])
    await x.context.close()
    // 40 Thai letters are 120 bytes, more than the QR maker takes: the payment window must stay usable
    const tooLong = 'ก'.repeat(40), y = await open({ size: PC, qrNumber: tooLong, look: lookName }), q = y.page
    await q.locator('button', { hasText: 'ครัวซองต์' }).first().click(); await q.getByRole('button', { name: lookName === 'new' ? 'รับเงิน' : /ชำระเงิน/ }).first().click()
    await q.locator('button', { hasText: 'QR' }).first().click(); await q.getByText('ยาวเกินทำ QR').waitFor()
    check(`${lookName}: text too long for a QR shows the number instead`, await q.getByText(tooLong).isVisible())
    // bills with a note, already there
    const bill = { queue_number: 7, staff_note: 'แพ้นม' }
    y.state.queue = [{ ...bill, order_id: 'n1', queue_status: 'waiting', summary: 'Latte' }]
    y.state.orders = [{ ...bill, id: 'n1', status: 'paid', total_lak: 1000, payment_method: 'cash', discount_amount: 0, created_at_vt: new Date().toISOString(), items: [{ name: 'Latte', qty: 1, note: null }] }]
    await q.reload(); await q.locator('button', { hasText: /คิว|ออเดอร์/ }).first().click(); await q.getByText('โน้ต: แพ้นม').nth(1).waitFor()
    check(`${lookName}: the note shows with the queue and with the bill`, await q.getByText('โน้ต: แพ้นม').count() === 2)
    if (SHOTS) await q.screenshot({ path: `${SHOTS}/pc-20-note-${lookName}.png` })
    await y.context.close()
  }
}

// what the staff type on a bill, and the account a transfer went to, can be read again with the queue and the bill
async function notes() {
  const x = await open({ size: PC }), { page: p, state } = x
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click()
  await p.getByRole('dialog').getByRole('button', { name: 'โอน', exact: true }).click(); await p.getByText('Second Bank').click()
  await b(p, 'ชื่อ เบอร์โทร โต๊ะ หมายเหตุ').click(); await p.getByLabel('หมายเหตุ', { exact: true }).fill('แพ้นม')
  await p.locator('button', { hasText: 'เงินเข้าแล้ว' }).click(); await b(p, 'บิลใหม่').click()
  check('note and bank account are sent with the bill', state.orders[0]?.staff_note === 'แพ้นม · โอนเข้า Second Bank 000-333-444', state.orders[0]?.staff_note)
  await p.locator('header button', { hasText: 'คิว' }).click(); await look(x, 'pc-18-notes')
  check('the note shows with the queue and with the bill', await p.getByText('โน้ต: แพ้นม · โอนเข้า Second Bank 000-333-444').count() === 2)
  await x.context.close()
}

async function phone() {
  const x = await open({ size: PHONE }), { page: p, state } = x
  await p.locator('main button', { hasText: 'ชาดำเย็น' }).first().click(); await look(x, 'phone-2-options'); check('phone: a drink named iced starts as iced', await p.getByRole('dialog').getByRole('button', { name: 'เย็น', pressed: true }).count() === 1); await p.locator('button', { hasText: 'เพิ่มลงบิล' }).click()
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await look(x, 'phone-1-sell')
  await b(p, 'ดูบิล · 2').click(); await look(x, 'phone-3-bill'); await b(p, 'กลับไปเมนู').click()
  await p.locator('button', { hasText: 'รับเงิน 53,000' }).click(); await b(p, '100,000').click(); await look(x, 'phone-4-cash'); await b(p, 'QR โค้ด').click(); await p.getByText('02000000').waitFor(); await look(x, 'phone-5-qr', { shot: false })
  await b(p, 'เงินสด').click(); await p.locator('button', { hasText: 'ทอน 47,000' }).click(); await b(p, 'บิลใหม่').waitFor(); await look(x, 'phone-6-done', { shot: false }); await b(p, 'บิลใหม่').click(); check('phone sale', state.orders.length === 1)
  await p.locator('header button', { hasText: 'คิว' }).click(); await look(x, 'phone-7-drawer', { shot: false }); await b(p, 'ปิด').click(); await p.waitForTimeout(600) // the menu button lies under this one: sooner is a double tap and is ignored
  await b(p, 'เพิ่มเติม').click(); await look(x, 'phone-8-more', { shot: false }); check('phone: held bills and shift are in the menu', await p.getByRole('dialog').getByRole('button', { name: /บิลที่พัก/ }).isVisible() && await p.getByRole('dialog').getByRole('button', { name: 'เปิด/ปิดกะ' }).isVisible())
  check('phone: no page errors', !x.errors.length, x.errors.join())
}
async function langs(lang) {
  const x = await open({ size: PC, lang, role: 'cashier' }), { page: p } = x
  const words = { en: ['Butter Croissant', 'Black Tea', 'Add to bill', 'Take payment', 'QR', 'Exact', 'Cash', 'New bill', 'Queue / receipts', 'More', 'Close', 'Main menu'], lo: ['ຄົວຊອງ', 'ຊາດຳເຢັນ', 'ເພີ່ມໃສ່ບິນ', 'ຮັບເງິນ', 'QR', 'ພໍດີ', 'ເງິນສົດ', 'ບິນໃໝ່', 'ຄິວ / ໃບບິນ', 'ເພີ່ມເຕີມ', 'ປິດ', 'ເມນູຫຼັກ'] }[lang]
  await p.evaluate(() => { const e = JSON.parse(localStorage.getItem('alan_active_employee')); localStorage.setItem('alan_active_employee', JSON.stringify({ ...e, name: 'Noi' })) }); await p.reload(); await p.getByText(words[0]).first().waitFor()
  await p.locator('main button', { hasText: words[1] }).first().click(); await look(x, `${lang}-options`, { lang, shot: false }); await p.locator('button', { hasText: words[2] }).click(); await look(x, `${lang}-sell`, { lang })
  await p.locator('aside').getByRole('button', { name: words[3], exact: true }).click(); await b(p, words[4]).click(); await look(x, `${lang}-qr`, { lang, shot: false }); await b(p, words[6]).click(); await b(p, words[5]).click(); await look(x, `${lang}-cash`, { lang })
  await p.keyboard.press('Enter'); await b(p, words[7]).waitFor(); await look(x, `${lang}-done`, { lang, shot: false }); await b(p, words[7]).click()
  await p.locator('header button', { hasText: words[8] }).click(); await look(x, `${lang}-drawer`, { lang, shot: false }); await b(p, words[10]).click()
  await b(p, words[9]).click(); check(`${lang}: cashier has no main menu`, !await b(p, words[11]).count())
  check(`${lang}: no page errors`, !x.errors.length, x.errors.join())
}
async function classicShots() {
  for (const [name, size] of [['pc', PC], ['phone', PHONE]]) {
    const x = await openPos(browser, APP, { look: 'classic', size }), { page: p } = x
    await p.locator('button', { hasText: 'ครัวซองต์' }).first().click(); if (SHOTS) await p.screenshot({ path: `${SHOTS}/classic-${name}-1-sell.png` })
    await p.keyboard.press('Space'); if (SHOTS) await p.screenshot({ path: `${SHOTS}/classic-${name}-2-cash.png` }); await x.context.close()
  }
  const x = await openPos(browser, APP, { look: 'classic', storage: { pos_look: '' } }); check('a device that never chose gets the new look', await x.page.locator('aside').isVisible() && !await x.page.getByText('Cafe OS').count())
  await x.page.evaluate(() => localStorage.removeItem('pos_look')); await x.page.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click(); await x.page.getByRole('dialog').getByRole('button', { name: 'ตั้งค่าเครื่องนี้' }).click(); await x.page.getByRole('button', { name: '58 mm' }).click(); await x.page.getByRole('button', { name: 'บันทึก' }).click()
  check('saving other settings does not choose a look', await x.page.evaluate(() => localStorage.getItem('pos_look') === null && localStorage.getItem('pos_paper_width') === '58')); await x.context.close()
}
await Promise.all([['pc', pc], ['notes', notes], ['own QR', ownQr], ['phone', phone], ['en', () => langs('en')], ['lo', () => langs('lo')], ['classic', classicShots]].map(([n, f]) => f().catch(e => check(`${n} finished`, false, String(e.stack).slice(0, 700)))))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
