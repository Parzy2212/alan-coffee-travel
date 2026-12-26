// The printed HTML of receipts and of the close-shift summary ("windows" and "system" printing) must stay
// byte for byte what it was before printing to Bluetooth printers was added.
//   node scripts/test-receipt-html.mjs           compare with scripts/fixtures/receipt-html.json
//   node scripts/test-receipt-html.mjs --write   write that file (only from code known to be right)
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const out = mkdtempSync(join(tmpdir(), 'receipt-html-'))
const done = new Set()
// the app's own modules, compiled to plain JavaScript side by side
function compile(path) {
  const file = path.replaceAll('/', '_') + '.mjs'
  if (done.has(path)) return file
  done.add(path)
  let js = ts.transpileModule(readFileSync(`${path}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  js = js.replace(/(from\s+|import\()(['"])(@\/|\.\.?\/)([^'"]+)\2/g, (_, pre, q, root, rest) => {
    const target = root === '@/' ? rest : join(path, '..', root + rest).replaceAll('\\', '/')
    return existsSync(`${target}.ts`) ? `${pre}${q}./${compile(target)}${q}` : `${pre}${q}./${target}${q}`
  })
  writeFileSync(join(out, file), js)
  return file
}
const load = path => import(pathToFileURL(join(out, compile(path))))
mkdirSync(out, { recursive: true })
const { buildReceiptHtml } = await load('lib/receipt-print')
const { buildSummaryBlocks } = await load('lib/print/shift-summary')
const { renderHtml } = await load('lib/print/doc')
const buildSummaryHtml = (s, shop, mm) => renderHtml(buildSummaryBlocks(s, shop), mm, 'th')

const design = { showLogo: true, showReceiptNum: true, showStaff: false, showQueueLarge: true, showItemPrice: true, extraLine1: '', extraLine2: '', blankLines: 4 }
const sale = {
  shopName: 'Test <Shop> & "Co"', queue: 7, receipt: '007', table: 'A1', customer: 'ลูกค้า', staffName: 'Noi',
  cartSnapshot: [
    { qty: 2, recipe: { product_name: 'Latte', product_name_th: 'ลาเต้', product_name_lo: 'ລາເຕ້', price_lak: 35000 }, customization: 'หวานน้อย · เย็น · extra shot x2, ห่อแยก', unitPrice: 43000 },
    { qty: 1, recipe: { product_name: 'Croissant', price_lak: 28000 }, customization: '' },
  ],
  subtotal: 114000, discountAmt: 4000, discountReason: 'โปรโมชัน', finalTotal: 110000, method: 'cash', received: 200000, change: 90000, vatPct: 0,
  footerText: 'Thank you', phone: '020 000', address: 'Road 1', soldAt: '2026-01-02T03:04:00Z',
}
const sales = { bills: 3, void_bills: 1, void_total: 5000, refund_bills: 1, refund_cash: 1000, test_bills: 1, test_total: 2000, total: 90000, by_method: { cash: { bills: 1, amount: 30000 }, transfer: { bills: 1, amount: 40000 }, qr: { bills: 1, amount: 20000 } } }
const summary = {
  opened_at: '2026-01-02T01:00:00Z', opened_by: 'Noi', counted_at: '2026-01-02T09:00:00Z', closed_at: '2026-01-02T09:05:00Z', carried_over: 90000, opening_cash: 100000, opening_reason: 'bank',
  sales, cash_sales: 30000, paid_out: 5000, paid_in: 2000, movements: [{ kind: 'paid_out', amount: 5000, category: 'อื่นๆ', note: 'x<y' }, { kind: 'paid_in', amount: 2000, category: 'เติมเงินทอน', note: null }],
  expected: 127000, counted: 126000, difference: -1000, diff_reason: 'coins', recounts: 1, counted_by: 'Noi', closed_by: 'Dee', checked_by: 'Boss', no_checker: false,
}
const results = {}
for (const lang of ['en', 'th', 'lo']) for (const mm of [58, 80]) {
  results[`sale ${lang} ${mm}`] = buildReceiptHtml(sale, lang, design, mm)
  results[`plain ${lang} ${mm}`] = buildReceiptHtml({ ...sale, table: '', customer: '', discountAmt: 0, method: 'split', received: 60000, splitTransfer: 50000, change: 0, isTest: true, isBirthday: true, pointsEarned: 5, pointsBalance: 40, footerText: '', phone: '', address: '' }, lang,
    { ...design, showStaff: true, showQueueLarge: false, showItemPrice: false, showLogo: false, showReceiptNum: false, extraLine1: 'one', extraLine2: 'two', blankLines: 1 }, mm)
}
results['summary 58'] = buildSummaryHtml(summary, 'Test Shop', 58)
results['summary before open 58'] = buildSummaryHtml({ ...summary, opening_cash: 135000 }, 'Test Shop', 58)
results['summary alone 80'] = buildSummaryHtml({ ...summary, no_checker: true, difference: 0, diff_reason: null, recounts: 0, carried_over: null, movements: [], sales: { bills: 0, void_bills: 0, by_method: {} } }, 'Test Shop', 80)
// a bank deposit (139) is listed apart from the paid-outs that are costs, and the two add up to the paid-out figure
const { DEPOSIT_CATEGORY } = await load('lib/print/shift-summary')
const slip = buildSummaryHtml({ ...summary, paid_out: 705000, movements: [...summary.movements, { kind: 'paid_out', amount: 700000, category: DEPOSIT_CATEGORY, note: 'BCEL' }] }, 'Test Shop', 58)
const deposit = slip.includes(`${DEPOSIT_CATEGORY} (1)`) && slip.includes('-700,000') && slip.includes('BCEL 700,000') && slip.includes('จ่ายออก (1)') && slip.includes('-5,000') && !slip.includes('705,000')
rmSync(out, { recursive: true, force: true })

const FIXTURE = 'scripts/fixtures/receipt-html.json'
if (process.argv[2] === '--write') { writeFileSync(FIXTURE, JSON.stringify(results, null, 1) + '\n'); console.log(`written: ${Object.keys(results).length} documents`); process.exit(0) }
const want = JSON.parse(readFileSync(FIXTURE, 'utf8'))
let bad = 0
console.log(deposit ? 'PASS' : 'FAIL', 'summary with a bank deposit'); if (!deposit) bad++
for (const name of new Set([...Object.keys(want), ...Object.keys(results)])) {
  const ok = want[name] === results[name]
  console.log(ok ? 'PASS' : 'FAIL', name); if (!ok) { bad++; console.log(' want', want[name]?.slice(0, 400), '\n got ', results[name]?.slice(0, 400)) }
}
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
