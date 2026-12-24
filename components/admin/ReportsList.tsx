'use client'
import type { ReactNode } from 'react'
import { adminDb, type AdminList } from './api'
import type { StaffReport } from './types'
import { day, time } from './MessagesTab'
import { ErrorBox, ListState, useChange } from './ui'
import s from './admin.module.css'

const KIND_TH: Record<string, string> = { print: 'พิมพ์ไม่ออก', pay: 'รับเงินไม่ได้', cash: 'ยอดเงินไม่ตรง', menu: 'เมนูหรือราคาผิด', slow: 'ช้าหรือค้าง', other: 'เรื่องอื่น' }

function deviceFacts(info: Record<string, unknown>): string[] {
  const print = info.lastPrint && typeof info.lastPrint === 'object' ? info.lastPrint as Record<string, unknown> : {}
  return [
    typeof info.lastQueue === 'number' && `คิวล่าสุด ${info.lastQueue}`,
    typeof info.waitingBills === 'number' && info.waitingBills > 0 && `บิลรอส่ง ${info.waitingBills}`,
    info.online === false && 'ตอนแจ้งไม่มีเน็ต',
    print.result === 'error' && `พิมพ์ครั้งล่าสุดไม่สำเร็จ: ${String(print.error ?? '')}`,
  ].filter(f => f !== false)
}

export function ReportsList({ list, header }: { list: AdminList<StaffReport>; header: ReactNode }) {
  const change = useChange()

  async function setStatus(r: StaffReport, status: 'new' | 'done') {
    const ok = await change.run(async () => { await adminDb({ table: 'pos_reports', action: 'update', id: r.id, data: { status } }) })
    if (ok) list.patch(r.id, { status })
  }

  // open ones first, those that stop the shop from selling on top
  const rank = (r: StaffReport) => r.status !== 'new' ? 2 : r.can_sell ? 1 : 0
  const shown = [...list.rows].sort((a, b) => rank(a) - rank(b))

  return (
    <>
      {header}
      <div className={s.body}>
        <div className={s.stick}>{change.error ? <ErrorBox title="ยังไม่ได้เปลี่ยนสถานะ" error={change.error} /> : null}</div>
        <ListState list={list} what="เรื่องที่พนักงานแจ้ง" empty="ยังไม่มีเรื่องที่พนักงานแจ้ง" />
        <div className={s.cards}>
          {shown.map(r => {
            const open = r.status === 'new'
            const facts = deviceFacts(r.info)
            return (
              <article key={r.id} className={`${s.card} ${s.col}`}>
                <div className={s.spread}><b className={s.name}>{r.number} {KIND_TH[r.kind] ?? r.kind}</b>
                  <span className={`${s.st} ${!open ? s.okText : r.can_sell ? s.waText : s.erText}`}>{!open ? 'แก้แล้ว' : r.can_sell ? 'ยังขายต่อได้' : 'ขายต่อไม่ได้'}</span></div>
                <div className={`${s.sm} ${s.mu}`}>{r.employees?.name ?? 'ไม่ทราบชื่อ'} · {day(r.reported_at)} เวลา {time(r.reported_at)}</div>
                {r.note && <p className={s.message}>{r.note}</p>}
                {facts.length > 0 && <div className={`${s.sm} ${s.mu} ${s.wrap}`}>{facts.join(' · ')}</div>}
                {typeof r.info.device === 'string' && <div className={`${s.sm} ${s.mu} ${s.wrap}`}>{r.info.device}</div>}
                {r.answer && <p className={s.message}>ผลตรวจ: {r.answer}</p>}
                <button className={s.bt} disabled={change.busy} onClick={() => void setStatus(r, open ? 'done' : 'new')}>{open ? 'แก้แล้ว' : 'เปิดเรื่องอีกครั้ง'}</button>
              </article>
            )
          })}
        </div>
      </div>
    </>
  )
}
