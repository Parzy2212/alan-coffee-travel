// The close-shift summary as printed, and the shapes the drawer functions return.
import type { Block } from '@/lib/print/doc'

export const METHOD_LABEL: Record<string, string> = { cash: 'เงินสด', transfer: 'โอน', qr: 'QR', card: 'บัตร', split: 'แยกจ่าย (บิลเก่า)' }

export type Movement = { id?: string; kind: 'paid_out' | 'paid_in'; amount: number; category: string; note: string | null; at?: string; by?: string | null }
// Money taken to the bank or kept by the owner: out of the drawer like any paid-out, but not a cost, so it is shown apart.
// The same words are in migration 139, which writes no expense for them
export const DEPOSIT_CATEGORY = 'ฝากธนาคาร / เจ้าของเก็บ'
// `total` is the paid-out figure the database saved for the shift; `movements` are the shift's entries
export function splitPaidOut<M extends { kind: string; amount: number; category: string; voided?: boolean }>(total: number, movements: M[]) {
  const outs = movements.filter(m => m.kind === 'paid_out' && !m.voided)
  const deposits = outs.filter(m => m.category === DEPOSIT_CATEGORY)
  const deposited = deposits.reduce((sum, m) => sum + Number(m.amount), 0)
  return { costs: outs.filter(m => m.category !== DEPOSIT_CATEGORY), costTotal: total - deposited, deposits, deposited }
}

export type MethodSum = { bills: number; amount?: number }
export type Sales = {
  bills: number; void_bills: number; refund_bills?: number; by_method: Record<string, MethodSum>
  total?: number; cash?: number; cash_sold?: number; refund_cash?: number; void_total?: number
  test_bills?: number; test_total?: number
}
export type Session = {
  id: string; status: 'open' | 'counted'; opened_at: string; opened_by: string | null
  opening_cash: number; carried_over: number | null; opening_reason: string | null
  counted_at: string | null; counted_by: string | null
}
export type Result = { counted: number; expected: number; difference: number; cash_sales: number; paid_out: number; paid_in: number; recounts: number }
export type DrawerState = {
  session: Session | null
  carried_over?: number | null
  cash_since_count?: number  // 120: part of carried_over, sold after the last count
  carried_from?: { counted_at: string; counted_by: string | null } | null
  movements?: Movement[]
  sales?: Sales
  result?: Result | null
}
export type Summary = {
  opened_at: string; opened_by: string | null; counted_at: string; closed_at: string
  carried_over: number | null; opening_cash: number; opening_reason: string | null
  sales: Sales; cash_sales: number; paid_out: number; paid_in: number; movements: Movement[]
  expected: number; counted: number; difference: number; diff_reason: string | null; recounts: number
  counted_by: string | null; closed_by: string | null; checked_by: string | null; no_checker: boolean
}
export type Field = 'amount' | 'pin' | 'mgr'
export type View = 'main' | 'move' | 'count' | 'recount' | 'cancel'

export const fmt  = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString('en-US')
export const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n))
// Cash sold after the last count and before this opening: in the opening amount and in the cash sales, so taken off once (120).
// Worked out from the figures saved at the count, so the lines always add up to `expected`; the database's own
// cash_before_open is worked out again on every call and moves when a late offline bill arrives.
export const cashBeforeOpen = (opening: number, r: { cash_sales: number; paid_out: number; paid_in: number; expected: number }) =>
  Math.round(opening + r.cash_sales - r.paid_out + r.paid_in - r.expected)
export const time = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' })
  : ''
export const dateTime = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' }).replace(',', '')
  : ''

export function buildSummaryBlocks(s: Summary, shopName: string): Block[] {
  const row = (l: string, r: string, cls = ''): Block => ({ t: 'row', l, r, cls })
  const c   = (text: string, cls = ''): Block => ({ t: 'c', text, cls })
  const sub = (text: string): Block => ({ t: 'text', text, cls: 'sub' })
  const small = (text: string): Block => ({ t: 'text', text, cls: 's' })
  const hr: Block = { t: 'hr' }, strong: Block = { t: 'hr', strong: true }
  const out: Block[] = [c(shopName, 'b big'), c('ใบสรุปปิดกะ', 'b'), c(`${dateTime(s.opened_at)} - ${time(s.counted_at)}`), hr]
  const bm = s.sales.by_method ?? {}
  for (const k of ['cash', 'transfer', 'qr', 'card', 'split']) {
    if (bm[k]) out.push(row(`${METHOD_LABEL[k]} (${bm[k].bills})`, fmt(bm[k].amount)))
  }
  out.push(row(`รวมขาย (${s.sales.bills})`, fmt(s.sales.total), 'b'))
  if (s.sales.void_bills > 0) out.push(row(`ยกเลิกบิล (${s.sales.void_bills})`, fmt(s.sales.void_total)))
  if ((s.sales.test_bills ?? 0) > 0) out.push(row(`บิลทดสอบ (${s.sales.test_bills}) ไม่นับ`, fmt(s.sales.test_total), 'b'))
  if ((s.sales.refund_bills ?? 0) > 0) out.push(sub(`(คืนเงินบิลกะก่อน ${s.sales.refund_bills} บิล ${fmt(s.sales.refund_cash)} หักในขายเงินสดแล้ว)`))
  out.push(strong, row('ยอดโอนรวมของกะนี้', `${fmt(bm.transfer?.amount)} (${bm.transfer?.bills ?? 0} บิล)`, 'b'))
  if (bm.qr) out.push(row('ยอด QR รวมของกะนี้', `${fmt(bm.qr.amount)} (${bm.qr.bills} บิล)`, 'b'))
  out.push(sub('เทียบกับยอดเข้าในแอปธนาคาร'))
  out.push(hr, row('เงินเปิดกะ', fmt(s.opening_cash)))
  if (s.carried_over !== null && s.carried_over !== s.opening_cash) {
    out.push(sub(`(ยกมา ${fmt(s.carried_over)}${s.opening_reason ? `: ${s.opening_reason}` : ''})`))
  }
  const before = cashBeforeOpen(s.opening_cash, s)
  if (before) out.push(row('หักเงินสดก่อนเปิดกะ', sign(-before)), sub('(รวมอยู่ในเงินเปิดกะแล้ว)'))
  out.push(row('ขายเงินสด', fmt(s.cash_sales)))
  const { costs, costTotal, deposits, deposited } = splitPaidOut(s.paid_out, s.movements)
  const ins  = s.movements.filter(m => m.kind === 'paid_in')
  if (costs.length) {
    out.push(row(`จ่ายออก (${costs.length})`, `-${fmt(costTotal)}`))
    for (const m of costs) out.push(sub(`${m.category}${m.note ? ' ' + m.note : ''} ${fmt(m.amount)}`))
  }
  if (deposits.length) {
    out.push(row(`${DEPOSIT_CATEGORY} (${deposits.length})`, `-${fmt(deposited)}`))
    for (const m of deposits) out.push(sub(`${m.note ? m.note + ' ' : ''}${fmt(m.amount)}`))
  }
  if (ins.length) {
    out.push(row(`ใส่เงินเข้า (${ins.length})`, `+${fmt(s.paid_in)}`))
    for (const m of ins) out.push(sub(`${m.category}${m.note ? ' ' + m.note : ''} ${fmt(m.amount)}`))
  }
  out.push(strong, row('ควรมี', fmt(s.expected)), row('นับได้', fmt(s.counted), 'b'))
  out.push(row(s.difference < 0 ? 'ขาด' : s.difference > 0 ? 'เกิน' : 'ตรง', sign(s.difference), 'b big'))
  if (s.diff_reason) out.push({ t: 'text', text: `เหตุผล: ${s.diff_reason}` })
  if (s.recounts > 0) out.push(small(`นับซ้ำโดยผู้จัดการ ${s.recounts} ครั้ง`))
  out.push(hr, small(`คนนับ: ${s.counted_by ?? '-'} ${time(s.counted_at)}`))
  if (s.closed_by && s.closed_by !== s.counted_by) out.push(small(`คนปิดกะ: ${s.closed_by}`))
  out.push(small(s.no_checker ? 'ไม่มีผู้ตรวจ' : `ผู้ตรวจ: ${s.checked_by ?? '-'} ${time(s.closed_at)}`))
  out.push({ t: 'sign', label: 'ลงชื่อคนนับ' }, { t: 'sign', label: 'ลงชื่อผู้ตรวจ' }, { t: 'gap', mm: 8 })
  return out
}
