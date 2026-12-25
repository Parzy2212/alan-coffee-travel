// Printing to Bluetooth printers without any hardware: a fake BLE printer in the page and a fake app
// bridge collect the bytes, which are decoded back to PNG files to be looked at. Also: a failing
// print never touches the sale, and "windows"/"system" still go through window.print.
//   node scripts/test-pos-print.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { launch, openPos } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', OUT = process.argv[3] ?? 'print-shots'
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()

/* ── ESC/POS back to a picture ── */
function crc(buf) { let c, crc = 0xffffffff; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c } return (crc ^ 0xffffffff) >>> 0 }
function png(rows, width) {
  const chunk = (type, data) => { const len = Buffer.alloc(4), sum = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(rows.length, 4); head[8] = 8; head[9] = 0
  const raw = Buffer.concat(rows.map(r => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, (_, x) => (r[x >> 3] & (0x80 >> (x & 7))) ? 0 : 255))])))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// only the commands the encoder sends are accepted: anything else in the stream is a fault
function decode(bytes) {
  const rows = []; let i = 0, rowBytes = 0, cut = false
  if (bytes[0] !== 0x1b || bytes[1] !== 0x40) throw new Error('no reset at the start')
  i = 2
  while (i < bytes.length) {
    if (bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
      rowBytes = bytes[i + 4] | bytes[i + 5] << 8
      const h = bytes[i + 6] | bytes[i + 7] << 8; i += 8
      for (let y = 0; y < h; y++, i += rowBytes) { if (i + rowBytes > bytes.length) throw new Error('picture cut short'); rows.push(bytes.slice(i, i + rowBytes)) }
    } else if (bytes[i] === 0x1d && bytes[i + 1] === 0x56) { cut = true; i += 4 }
    else throw new Error(`unknown byte ${bytes[i]} at ${i}`)
  }
  return { rows, width: rowBytes * 8, cut }
}
function save(name, bytes) {
  const d = decode(bytes)
  writeFileSync(`${OUT}/${name}.png`, png(d.rows, d.width))
  const ink = d.rows.reduce((n, r) => n + r.some(b => b), 0)
  return { ...d, height: d.rows.length, ink }
}

/* ── the fake printer and the fake app, put into the page before it loads ── */
const fakeBle = () => {
  window.__ble = { bytes: [], chunks: [], chooser: 0, connects: 0, fail: null, open: 0, overlap: false }
  const write = async value => {
    const b = window.__ble
    if (b.open) b.overlap = true
    b.open++
    await new Promise(r => setTimeout(r, 1))
    b.open--
    if (b.fail === 'write' && b.chunks.length >= 3) throw new DOMException('gone', 'NetworkError')
    b.chunks.push(value.byteLength); b.bytes.push(...new Uint8Array(value.buffer ?? value))
  }
  const gatt = { connected: false,
    async connect() { window.__ble.connects++; if (window.__ble.fail === 'connect') throw new DOMException('no', 'NetworkError'); this.connected = true; return { getPrimaryServices: async () => [{ getCharacteristics: async () => [{ properties: { write: true, writeWithoutResponse: true }, writeValueWithResponse: write, writeValueWithoutResponse: write }] }] } },
    disconnect() { this.connected = false } }
  const device = { id: 'fake-1', name: 'Test BLE Printer', gatt }
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: {
    async requestDevice() { window.__ble.chooser++; if (window.__ble.fail === 'cancel') throw new DOMException('cancelled', 'NotFoundError'); return device },
  } })
}
const fakeApp = () => {
  window.__app = { sent: [], calls: [], fail: false }
  const say = v => JSON.stringify(v)
  window.PosPrinterApp = {
    list: () => { window.__app.calls.push('list'); return say({ ok: true, printers: [{ id: 'AA:BB', name: 'Paired Printer' }, { id: 'CC:DD', name: 'Second Printer' }] }) },
    connect: id => { window.__app.calls.push('connect ' + id); return say(window.__app.fail || { ok: true }) },
    send: (id, base64, options) => { window.__app.calls.push('send ' + id); window.__app.sent.push({ id, base64, options: JSON.parse(options) }); return say({ ok: true }) },
    status: () => say({ ok: true, connected: true }),
  }
}

const b = (p, name) => p.getByRole('button', { name, exact: true })
const PHONE = { width: 390, height: 844 }
const openSettings = async p => { await b(p, 'ฝึกขาย / แจ้งปัญหา').click(); await p.getByRole('dialog').getByRole('button', { name: 'ตั้งค่าเครื่องนี้' }).click() }
const closeSettings = p => p.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true }).click()
const bleBytes = p => p.evaluate(() => window.__ble.bytes.splice(0))
const sale = async (p, item = 'ครัวซองต์') => {
  await p.locator('main button', { hasText: item }).first().click()
  if (await p.locator('[class*="look_bar"]').isVisible()) await p.locator('[class*="look_bar"] button').last().click()
  else await p.locator('aside [data-help="takeMoney"]').click()
  await p.locator('[data-help="quickCash"] button').first().click()
  await p.locator('[data-help="payConfirm"]').click()
}
const newBill = p => p.getByRole('button', { name: /บิลใหม่/ }).click()

/* 1. setup, ruler at every paper width, receipts with long names, failures */
{
  const x = await openPos(browser, APP, { look: 'new', size: PHONE, init: fakeBle, storage: { pos_auto_print: 'true' } }), { page: p, state } = x
  await openSettings(p)
  await p.locator('[data-method="bluetooth"]').click()
  await b(p, 'ค้นหาเครื่องพิมพ์').click()
  const card = p.locator('[data-printer="fake-1"]')
  await card.waitFor()
  check('a found printer is saved and prints the receipts', await card.getByRole('button', { name: 'เครื่องที่พิมพ์ใบเสร็จ' }).count() === 1)
  await card.getByRole('button', { name: 'เชื่อมต่อ' }).click()
  await card.getByText('เชื่อมต่อแล้ว').waitFor()
  await p.screenshot({ path: `${OUT}/setup-phone.png` })
  const a = await p.evaluate(audit)
  check('setup window: contrast and 44px targets', !a.contrast.length && !a.small.length && !a.wide, [...a.contrast, ...a.small].join(' | '))
  const testPrint = async name => {
    await b(p, 'ทดสอบพิมพ์').click()
    await p.getByRole('status').filter({ hasText: 'ส่งงานพิมพ์แล้ว' }).waitFor({ timeout: 30000 })
    const bytes = await bleBytes(p)
    await p.waitForFunction(() => true)
    return save(name, bytes)
  }
  const widths = [['58', 384], ['80', 576], ['110', 832]]
  for (const [mm, dots] of widths) {
    await card.getByRole('button', { name: `${mm} mm` }).click()
    const r = await testPrint(`ruler-${mm}`)
    check(`test print ${mm} mm is ${dots} dots wide`, r.width === dots && r.ink > 100, `${r.width} ${r.ink}`)
    // both edge bars of the ruler are on the paper
    check(`test print ${mm} mm has both edge marks`, r.rows.some(row => (row[0] & 0x80) && (row[row.length - 1] & 0x01)))
  }
  await card.getByLabel('ความกว้างที่พิมพ์ (จุด)').fill('480'); await card.getByLabel('ความกว้างที่พิมพ์ (จุด)').press('Enter')
  check('custom width 480 dots', (await testPrint('ruler-custom-480')).width === 480)
  await card.getByRole('button', { name: 'กว้างขึ้น' }).click()
  check('one step wider adds 8 dots', (await testPrint('ruler-custom-488')).width === 488)
  await card.getByRole('button', { name: '58 mm' }).click()
  await card.getByRole('button', { name: '300 dpi' }).click()
  check('58 mm at 300 dpi is 576 dots', (await testPrint('ruler-58-300dpi')).width === 576)
  await card.getByRole('button', { name: '203 dpi' }).click()
  await card.locator('summary').click()
  const chunk = card.getByLabel('ไบต์ต่อชิ้น')
  await chunk.fill(''); await chunk.pressSequentially('150'); await chunk.press('Enter')
  check('a chunk size can be typed digit by digit', await chunk.inputValue() === '150')
  await chunk.fill('100'); await chunk.press('Enter')
  // renaming must not change what the chooser looks for after a reload
  await card.getByLabel('ชื่อ').fill('Counter')
  check('the announced name is kept when renamed', await p.evaluate(() => JSON.parse(localStorage.getItem('pos_printers'))[0].advertised) === 'Test BLE Printer')
  await card.getByRole('button', { name: 'ตัดกระดาษ' }).click()
  check('cutter on sends the cut command', (await testPrint('ruler-58-cut')).cut)
  await card.getByRole('button', { name: 'ตัดกระดาษ' }).click()
  check('cutter off does not', !(await testPrint('ruler-58-nocut')).cut)
  const sizes = await p.evaluate(() => ({ max: Math.max(...window.__ble.chunks), overlap: window.__ble.overlap }))
  check('sent in pieces of 100 bytes or less, one at a time', sizes.max <= 100 && !sizes.overlap, JSON.stringify(sizes))
  await closeSettings(p)

  // a real sale prints a picture, and the sale call is the usual one
  await sale(p)
  await p.getByText('ส่งพิมพ์แล้ว').waitFor({ timeout: 30000 })
  const first = save('receipt-58-th', await bleBytes(p))
  check('a sale prints a receipt picture', first.width === 384 && first.ink > 200 && await p.evaluate(() => window.__prints) === 0)
  await newBill(p)

  // failure: the sale stands, is recorded once, and the receipt can be printed again
  for (const [fail, text] of [['write', /ส่งไป .* ไม่จบ/], ['connect', /เชื่อมต่อ .* ไม่ได้/]]) {
    const before = state.rpc.filter(r => r.fn === 'checkout_order').length
    await p.evaluate(f => { window.__ble.fail = f; window.__ble.chunks = []; window.__ble.bytes = [] }, fail)
    if (fail === 'connect') await p.evaluate(async () => { (await navigator.bluetooth.requestDevice()).gatt.connected = false })
    await sale(p)
    await p.getByText(text).waitFor({ timeout: 30000 })
    check(`${fail} failure: clear Thai message, sale saved once`, state.rpc.filter(r => r.fn === 'checkout_order').length === before + 1)
    await p.evaluate(() => { window.__ble.fail = null; window.__ble.bytes = [] })
    await p.getByRole('button', { name: /พิมพ์อีกครั้ง|ลองพิมพ์|พิมพ์ซ้ำ/ }).click()
    await p.getByText('ส่งพิมพ์แล้ว').waitFor({ timeout: 30000 })
    check(`${fail} failure: reprint works and records no new sale`, save(`reprint-after-${fail}`, await bleBytes(p)).ink > 200 && state.rpc.filter(r => r.fn === 'checkout_order').length === before + 1)
    await newBill(p)
  }
  check('no page errors', !x.errors.length, x.errors.join())
  await x.context.close()
}

/* 2. long Thai and Lao names wrap at every width */
for (const [lang, dots] of [['th', 384], ['th', 576], ['th', 832], ['th', 448], ['lo', 384], ['lo', 576], ['lo', 832], ['lo', 448], ['en', 384]]) {
  const printer = { id: 'fake-1', name: 'Test BLE Printer', transport: 'bluetooth', role: 'receipt', dots, dotsPerMm: 8, marginDots: 4, cut: false, chunkBytes: 512, delayMs: 0 }
  const soldAt = new Date().toISOString()
  const long = { product_name: 'Iced caramel macchiato with oat milk and an extra shot of espresso', product_name_th: 'คาราเมลมัคคิอาโต้เย็นใส่นมข้าวโอ๊ตเพิ่มช็อตเอสเปรสโซพิเศษของทางร้าน', product_name_lo: 'ຄາລາເມວມັກຄີອາໂຕ້ເຢັນໃສ່ນົມເຂົ້າໂອດເພີ່ມຊັອດເອສເປຣສໂຊພິເສດຂອງຮ້ານ', price_lak: 45000 }
  const saved = { 7: { shopName: 'Test Shop', queue: 7, receipt: '007', table: 'A1', customer: 'คุณลูกค้าชื่อยาวมากเป็นพิเศษ', cartSnapshot: [{ qty: 2, recipe: long, customization: 'หวานน้อย · เย็น · extra shot x2, ห่อแยก', unitPrice: 1234000 }], subtotal: 2468000, discountAmt: 68000, discountReason: 'โปรโมชันประจำเดือนสำหรับสมาชิก', finalTotal: 2400000, method: 'split', received: 1400000, splitTransfer: 1000000, change: 0, vatPct: 0, footerText: 'ขอบคุณที่อุดหนุน', phone: '020 0000 0000', address: 'ถนนสีหอม บ้านวัดจัน เมืองจันทะบูลี นครหลวงเวียงจันทน์', lang, soldAt } }
  const x = await openPos(browser, APP, { look: 'new', size: PHONE, init: fakeBle, storage: { pos_print_method: 'bluetooth', pos_printers: JSON.stringify([printer]), pos_receipt_printer: 'fake-1', pos_reprint_receipts: JSON.stringify(saved) } }), { page: p } = x
  x.state.orders = [{ id: '90000000-0000-4000-8000-000000000007', queue_number: 7, status: 'paid', total_lak: 2400000, payment_method: 'split', customer_name: null, table_number: null, receipt_number: '007', discount_amount: 68000, void_reason: null, created_at_vt: soldAt, items: [] }]
  await p.reload(); await p.locator('main button').first().waitFor()
  // reprint from the queue window: the first print after a page load asks for the printer (a tap)
  await p.locator('header [data-help="queue"]').click()
  await p.getByRole('dialog').locator('button[aria-label*="007"]').click()
  await p.waitForFunction(() => window.__ble.bytes.length > 0 && window.__ble.open === 0)
  await p.waitForTimeout(500)
  const r = save(`long-names-${lang}-${dots}`, await bleBytes(p))
  const margin = r.rows.every(row => !(row[0] & 0x80) && !(row[row.length - 1] & 0x01))
  check(`long ${lang} names on ${dots} dots: nothing runs off the sides`, r.width === dots && r.ink > 300 && margin, `${r.width} ${r.ink} ${margin}`)
  await x.context.close()
}

/* 3. the app bridge */
{
  const x = await openPos(browser, APP, { look: 'new', size: PHONE, init: fakeApp }), { page: p } = x
  await openSettings(p)
  // window.print does nothing inside the app, so a new device must not start on it or be offered it
  check('inside the app, printing through the app is the only choice and already on', await p.locator('[data-method]').count() === 1 && await p.locator('[data-method="app"]').getAttribute('aria-pressed') === 'true')
  await b(p, 'ดูเครื่องที่จับคู่ไว้').click()
  await b(p, 'เพิ่ม Paired Printer').click()
  await b(p, 'ดูเครื่องที่จับคู่ไว้').click()
  await b(p, 'เพิ่ม Second Printer').click()
  check('two printers saved, the last added prints receipts', await p.locator('[data-printer]').count() === 2 && await p.locator('[data-printer="CC:DD"] [aria-pressed="true"]', { hasText: 'เครื่องที่พิมพ์ใบเสร็จ' }).count() === 1)
  await p.locator('[data-printer="AA:BB"]').getByRole('button', { name: 'ใช้พิมพ์ใบเสร็จ' }).click()
  await b(p, 'ทดสอบพิมพ์').click()
  await p.getByRole('status').filter({ hasText: 'ส่งงานพิมพ์แล้ว' }).waitFor({ timeout: 30000 })
  const sent = await p.evaluate(() => window.__app.sent)
  check('the app gets the job for the default printer with its transfer settings', sent.length === 1 && sent[0].id === 'AA:BB' && sent[0].options.chunkBytes === 100, JSON.stringify(sent.map(s => [s.id, s.options])))
  check('the app gets a whole picture', sent.length === 1 && save('app-ruler', [...Buffer.from(sent[0].base64, 'base64')]).width === 384)
  await p.locator('[data-printer="CC:DD"]').getByRole('button', { name: 'ลบ' }).click()
  check('a printer can be removed', await p.locator('[data-printer]').count() === 1)
  for (const [answer, text] of [
    [{ ok: false, code: 'connect', error: 'read failed' }, 'เชื่อมต่อ Paired Printer ไม่ได้'],
    [{ ok: false, code: 'blocked', error: 'no permission' }, 'แอปนี้ยังไม่ได้รับอนุญาต'],
    [{ ok: false, code: '', error: 'printer is off' }, 'printer is off'],
  ]) {
    await p.evaluate(a => { window.__app.fail = a }, answer)
    await b(p, 'ทดสอบพิมพ์').click()
    await p.getByRole('alert').filter({ hasText: text }).waitFor()
    check(`an app failure says why: ${answer.code || 'unknown'}`, true)
  }
  check('nothing went to window.print', await p.evaluate(() => window.__prints) === 0)
  check('app: no page errors', !x.errors.length, x.errors.join())
  await x.context.close()
}

/* 4. without the app or Web Bluetooth (iPad Safari): the choices are hidden and explained */
{
  const ipad = () => { Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' }); Object.defineProperty(navigator, 'bluetooth', { value: undefined }) }
  const x = await openPos(browser, APP, { look: 'new', size: { width: 768, height: 1024 }, touch: true, init: ipad }), { page: p } = x
  await openSettings(p).catch(async () => { await b(p, 'ฝึกขาย / แจ้งปัญหา').click() })
  check('iPad: no Bluetooth and no app choice, with the reason', await p.locator('[data-method="bluetooth"]').count() === 0 && await p.locator('[data-method="app"]').count() === 0 && await p.getByText(/AirPrint/).first().isVisible())
  await p.screenshot({ path: `${OUT}/setup-ipad.png` })
  await p.locator('[data-method="system"]').click()
  await b(p, 'ทดสอบพิมพ์').click()
  await p.getByRole('status').filter({ hasText: 'ส่งงานพิมพ์แล้ว' }).waitFor()
  check('system: prints through window.print', await p.evaluate(() => window.__prints) === 1)
  await x.context.close()
}

/* 5. a PC that never chose anything, classic look: window.print as before */
{
  const x = await openPos(browser, APP, { look: 'classic', init: fakeBle, storage: { pos_auto_print: 'true' } }), { page: p } = x
  await p.locator('button[title="ตั้งค่าเครื่องนี้"], button[aria-label="ตั้งค่าเครื่องนี้"]').first().click().catch(async () => { await p.getByRole('button', { name: /ตั้งค่า|⚙/ }).first().click() })
  await p.locator('[data-method="windows"][aria-pressed="true"]').waitFor()
  await p.screenshot({ path: `${OUT}/setup-classic.png` })
  await p.getByRole('button', { name: /ทดสอบพิมพ์/ }).click()
  await p.getByText('ส่งงานพิมพ์แล้ว').waitFor()
  check('windows: prints through window.print, nothing over Bluetooth', await p.evaluate(() => window.__prints === 1 && window.__ble.bytes.length === 0 && window.__ble.chooser === 0))
  await x.context.close()
}

await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
