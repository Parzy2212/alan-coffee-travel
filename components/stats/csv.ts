import type { ListName, Report } from './types'
import { actionName, nameIn, pageName } from './words'

// a name that starts like a formula would run in a spreadsheet, and other sites choose some of these names
const cell = (v: string | number | null) => {
  let s = v === null ? '' : String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function reportCsv(r: Report): string {
  const rows: (string | number | null)[][] = [['ตาราง', 'รายการ', 'จำนวน', 'คน', 'เวลาอ่านเฉลี่ย (วินาที)', 'ครั้งที่ติดต่อต่อ']]
  const t = r.current
  rows.push(['รวม', `${r.from} ถึง ${r.today}`, null])
  for (const [name, n] of [['ผู้เข้าชม (ประมาณ)', t.visitors], ['กลับมาอีก', t.returning_visitors], ['การเข้าชม', t.visits], ['หน้าที่เปิด', t.views], ['การเข้าชมที่ติดต่อ', t.contact_visits], ['เข้าแล้วไม่แตะ', t.silent_visits], ['โปรแกรมอัตโนมัติ', t.bot_views]] as const) rows.push(['รวม', name, n])
  for (const d of r.days) rows.push(['รายวัน (ผู้เข้าชม)', d.day, d.visitors, null, null, d.contacts])
  for (const p of r.pages) rows.push(['หน้า', pageName(p.name), p.n, p.visitors, p.seconds, p.contacted])
  for (const [list, items] of Object.entries(r.lists) as [ListName, NonNullable<Report['lists'][ListName]>][])
    for (const i of items) rows.push([list, nameIn(list, i.name), i.n, null, null, i.contacted])
  for (const a of r.actions) rows.push(['การกด', actionName(a), a.n])
  for (const p of r.problems) rows.push(['ปัญหา', `${p.label === '404' ? 'ไม่พบหน้า' : p.target} ${p.path}`, p.n])
  // the mark at the start tells Excel the file is UTF-8
  return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n')
}
