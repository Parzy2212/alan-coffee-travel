// The close-shift summary as printed, and the shapes the drawer functions return.
import { esc } from '@/lib/receipt-print'

export const METHOD_LABEL: Record<string, string> = { cash: 'เงินสด', transfer: 'โอน', qr: 'QR', card: 'บัตร', split: 'แยกจ่าย (บิลเก่า)' }

export type Movement = { id?: string; kind: 'paid_out' | 'paid_in'; amount: number; category: string; note: string | null; at?: string; by?: string | null }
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
export const time = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' })
  : ''
export const dateTime = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' }).replace(',', '')
  : ''

export function buildSummaryHtml(s: Summary, shopName: string, paperMm: 58 | 80): string {
  const row = (l: string, r: string, cls = '') => `<div class="r ${cls}"><span>${esc(l)}</span><span>${esc(r)}</span></div>`
  const c   = (t: string, cls = '') => `<div class="c ${cls}">${esc(t)}</div>`
  const out: string[] = [c(shopName, 'b big'), c('ใบสรุปปิดกะ', 'b'), c(`${dateTime(s.opened_at)} - ${time(s.counted_at)}`), '<hr>']
  const bm = s.sales.by_method ?? {}
  for (const k of ['cash', 'transfer', 'qr', 'card', 'split']) {
    if (bm[k]) out.push(row(`${METHOD_LABEL[k]} (${bm[k].bills})`, fmt(bm[k].amount)))
  }
  out.push(row(`รวมขาย (${s.sales.bills})`, fmt(s.sales.total), 'b'))
  if (s.sales.void_bills > 0) out.push(row(`ยกเลิกบิล (${s.sales.void_bills})`, fmt(s.sales.void_total)))
  if ((s.sales.test_bills ?? 0) > 0) out.push(row(`บิลทดสอบ (${s.sales.test_bills}) ไม่นับ`, fmt(s.sales.test_total), 'b'))
  if ((s.sales.refund_bills ?? 0) > 0) out.push(`<div class="sub">(คืนเงินบิลกะก่อน ${s.sales.refund_bills} บิล ${esc(fmt(s.sales.refund_cash))} หักในขายเงินสดแล้ว)</div>`)
  out.push('<hr class="d">', row('ยอดโอนรวมของกะนี้', `${fmt(bm.transfer?.amount)} (${bm.transfer?.bills ?? 0} บิล)`, 'b'))
  if (bm.qr) out.push(row('ยอด QR รวมของกะนี้', `${fmt(bm.qr.amount)} (${bm.qr.bills} บิล)`, 'b'))
  out.push('<div class="sub">เทียบกับยอดเข้าในแอปธนาคาร</div>')
  out.push('<hr>', row('เงินเปิดกะ', fmt(s.opening_cash)))
  if (s.carried_over !== null && s.carried_over !== s.opening_cash) {
    out.push(`<div class="sub">(ยกมา ${esc(fmt(s.carried_over))}${s.opening_reason ? `: ${esc(s.opening_reason)}` : ''})</div>`)
  }
  out.push(row('ขายเงินสด', fmt(s.cash_sales)))
  const outs = s.movements.filter(m => m.kind === 'paid_out')
  const ins  = s.movements.filter(m => m.kind === 'paid_in')
  if (outs.length) {
    out.push(row(`จ่ายออก (${outs.length})`, `-${fmt(s.paid_out)}`))
    for (const m of outs) out.push(`<div class="sub">${esc(m.category)}${m.note ? ' ' + esc(m.note) : ''} ${esc(fmt(m.amount))}</div>`)
  }
  if (ins.length) {
    out.push(row(`ใส่เงินเข้า (${ins.length})`, `+${fmt(s.paid_in)}`))
    for (const m of ins) out.push(`<div class="sub">${esc(m.category)}${m.note ? ' ' + esc(m.note) : ''} ${esc(fmt(m.amount))}</div>`)
  }
  out.push('<hr class="d">', row('ควรมี', fmt(s.expected)), row('นับได้', fmt(s.counted), 'b'))
  out.push(row(s.difference < 0 ? 'ขาด' : s.difference > 0 ? 'เกิน' : 'ตรง', sign(s.difference), 'b big'))
  if (s.diff_reason) out.push(`<div>เหตุผล: ${esc(s.diff_reason)}</div>`)
  if (s.recounts > 0) out.push(`<div class="s">นับซ้ำโดยผู้จัดการ ${s.recounts} ครั้ง</div>`)
  out.push('<hr>', `<div class="s">คนนับ: ${esc(s.counted_by ?? '-')} ${esc(time(s.counted_at))}</div>`)
  if (s.closed_by && s.closed_by !== s.counted_by) out.push(`<div class="s">คนปิดกะ: ${esc(s.closed_by)}</div>`)
  out.push(`<div class="s">${s.no_checker ? 'ไม่มีผู้ตรวจ' : `ผู้ตรวจ: ${esc(s.checked_by ?? '-')} ${esc(time(s.closed_at))}`}</div>`)
  const sig = (label: string) => `<div style="margin-top:10mm;border-top:1px solid #000;padding-top:1mm" class="c s">${esc(label)}</div>`
  out.push(sig('ลงชื่อคนนับ'), sig('ลงชื่อผู้ตรวจ'), '<div style="height:8mm"></div>')
  return `<div class="rcpt w${paperMm}" lang="th">${out.join('')}</div>`
}
