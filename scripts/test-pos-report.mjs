// Problem report window of the POS, both looks, three languages, phone and PC. Shop data is made up (pos-look-stub.mjs).
//   node scripts/test-pos-report.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos, SHOP } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const PHONE = { width: 390, height: 844 }, PC = { width: 1366, height: 768 }
const W = {
  th: { more: 'ฝึกขาย / แจ้งปัญหา', title: 'แจ้งปัญหา', kind: 'พิมพ์ไม่ออก', no: 'ขายต่อไม่ได้', send: 'ส่งเรื่อง', first: 'เลือกคำตอบทั้งสองข้อก่อน', back: 'กลับไปขาย', kept: /ยังไม่มีใครเห็นเรื่องนี้ ให้โทรบอกผู้จัดการ/ },
  lo: { more: 'ຝຶກຂາຍ / ແຈ້ງບັນຫາ', title: 'ແຈ້ງບັນຫາ', kind: 'ພິມບໍ່ອອກ', no: 'ຂາຍຕໍ່ບໍ່ໄດ້', send: 'ສົ່ງເລື່ອງ', back: 'ກັບໄປຂາຍ' },
  en: { more: 'Practise / report', title: 'Report a problem', kind: 'Does not print', no: 'No', send: 'Send', back: 'Back to selling' },
}
const waiting = p => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('pos_report:')).length)
const reports = state => state.rpc.filter(r => r.fn === 'pos_report_submit')

async function run(label, { size, look, lang = 'th' }) {
  const x = await openPos(browser, APP, { look, lang, size, storage: { pos_last_print_info: '{"time":"2026-01-01","result":"error","error":"no paper"}' } })
  const { page: p, state } = x, w = W[lang], d = p.getByRole('dialog', { name: w.title })
  const b = name => d.getByRole('button', { name, exact: true })
  const T = (name, ok, extra) => check(`[${label}] ${name}`, ok, extra)
  const open = async () => { if (look === 'new') await p.getByRole('button', { name: w.more, exact: true }).click(); await p.getByRole('button', { name: w.title, exact: true }).click(); await d.waitFor() }
  const seen = async name => {
    await p.waitForTimeout(200)
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label}-${name}.png` })
    const a = await p.evaluate(audit)
    T(`${name}: contrast, 44px targets`, !a.contrast.length && !a.small.length, JSON.stringify([a.contrast, a.small]))
    if (size) T(`${name}: no sideways scroll in the window`, await d.evaluate(el => el.scrollWidth <= el.clientWidth))
    if (lang !== 'th') T(`${name}: no Thai left`, !/[\u0E00-\u0E7F]/.test(await d.innerText()), await d.innerText())
  }

  await open(); await seen('form')
  T('cannot be sent before both answers', await d.locator('[class*=dialogFoot] button').isDisabled())
  // digits and Space belong to the text, not to the menu behind it
  await d.getByRole('textbox').pressSequentially('1 2 3'); T('typing adds nothing to the bill', await p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length) === 0)
  await p.locator('body').press('Escape'); T('Esc closes', await d.count() === 0)

  await open(); await b(w.kind).click(); await b(w.no).click(); await d.getByRole('textbox').fill('test note'); await seen('filled')
  await b(w.send).click(); await d.getByText('41', { exact: true }).waitFor(); await seen('sent')
  const [r] = reports(state)
  T('what is sent', r.args.p_shop_id === SHOP && r.args.p_kind === 'print' && r.args.p_can_sell === false && r.args.p_note === 'test note' && !!r.args.p_employee_id && r.args.p_info.look === look && r.args.p_info.lastPrint.error === 'no paper' && r.args.p_info.waitingBills === 0, JSON.stringify(r.args))
  T('nothing left on the device', await waiting(p) === 0)
  await b(w.back).click(); T('back to selling', await d.count() === 0)

  if (lang === 'th') {
    // no answer from the server: kept, then sent by itself with the same id
    state.down = true
    await p.evaluate(() => new Promise((ok, no) => { const q = indexedDB.open('alan-cafe-offline'); q.onsuccess = () => { const tx = q.result.transaction('pending-orders', 'readwrite'); tx.objectStore('pending-orders').put({ id: 'waiting-bill', payload: {}, createdAt: Date.now(), attempts: 0, lastAttempt: null, rejected: 'test' }); tx.oncomplete = () => { q.result.close(); ok() }; tx.onerror = no } }))
    await open(); await b(w.kind).click(); await b(w.no).click(); await b(w.send).click(); await d.getByText(w.kept).waitFor(); await seen('kept')
    T('a sold bill still on the device: do not charge again', await d.getByText('รอส่ง 1 ใบ').count() === 1)
    T('kept on the device', await waiting(p) === 1)
    const id = await p.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('pos_report:')).slice(11))
    state.down = false; await p.reload(); await p.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('pos_report:')), null, { timeout: 15000 })
    T('sent after reopening, same id', reports(state).at(-1).args.p_id === id)
    // storage full or blocked and no internet: says so, keeps the window and the text, and a second press sends the same report
    await open(); await b(w.kind).click(); await b(w.no).click(); await d.getByRole('textbox').fill('keep me')
    await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full') } }); state.refuse = { pos_report_submit: 'TOO_MANY_REPORTS' }
    await b(w.send).click(); await d.getByRole('alert').waitFor()
    T('not sent and not kept: said, text stays', await d.getByRole('textbox').inputValue() === 'keep me')
    state.refuse = null; await b(w.send).click(); await d.getByText('41', { exact: true }).waitFor()
    const two = reports(state).slice(-2); T('second press: the same report', two[0].args.p_id === two[1].args.p_id)
  }
  T('no page errors, no unknown requests', !x.errors.length && !x.leaks.length && !state.unknown.length, JSON.stringify([x.errors, x.leaks, state.unknown]))
  await x.context.close()
}

await Promise.all([
  run('new-phone', { look: 'new', size: PHONE }), run('classic-pc', { look: 'classic', size: PC }),
])
await Promise.all([run('new-pc-lo', { look: 'new', size: PC, lang: 'lo' }), run('new-phone-en', { look: 'new', size: PHONE, lang: 'en' })])
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
