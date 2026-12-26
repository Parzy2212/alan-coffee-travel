import { useState } from 'react'
import type { Report, TargetKey } from './types'
import { number } from './words'
import s from './stats.module.css'

const DAYS = 30

// "Is it time to open the next step?" The thresholds are a proposal the owner may change; this only compares.
export function NextStep({ step, onTarget }: { step: Report['next_step']; onTarget?: (key: TargetKey, value: number) => Promise<boolean> }) {
  const rows = ([
    ['visitors_per_day', 'ผู้เข้าชมเฉลี่ยต่อวัน', Math.round(step.last30.visitors / DAYS * 10) / 10, `ผู้เข้าชมรายวันของ ${DAYS} วันก่อนวันนี้ รวมกันแล้วหาร ${DAYS}`],
    ['contacts_30d', `การเข้าชมที่กดติดต่อใน ${DAYS} วัน`, step.last30.contact_visits, 'นับครั้งเข้าชมที่กด WhatsApp เบอร์โทร Facebook หรือส่งแบบฟอร์ม ไม่ใช่จำนวนลูกค้าที่จองจริง'],
  ] as const).flatMap(([key, label, now, how]) => step.targets[key] ? [{ key, label, now, how, target: step.targets[key]! }] : [])
  const enough = step.full_days >= DAYS
  const ready = enough && rows.length > 0 && rows.every(r => r.now >= r.target)
  return (
    <section className={s.card} data-part="next-step">
      <h2>ถึงเวลาเปิดขั้นต่อไปหรือยัง</h2>
      <p className={s.verdict}>{!enough ? `ยังบอกไม่ได้ มีข้อมูลเต็มวันแล้ว ${number(step.full_days)} จาก ${DAYS} วัน` : ready ? 'ถึงเกณฑ์ที่ตั้งไว้แล้ว' : 'ยังไม่ถึงเกณฑ์ที่ตั้งไว้'}</p>
      {rows.map(r => (
        <div key={r.key} className={s.goal}>
          <div className={s.line}><span>{r.label}</span><b>{number(r.now)} / {number(r.target)}</b></div>
          <div className={s.track} aria-hidden><i style={{ width: `${Math.min(100, r.now / r.target * 100)}%` }} /></div>
          <span className={s.how}>{r.how}</span>
          {onTarget && <Target label={r.label} value={r.target} save={value => onTarget(r.key, value)} />}
        </div>
      ))}
      <span className={s.how}>เกณฑ์เป็น<b>ข้อเสนอ</b> ไม่ใช่กฎ เปลี่ยนได้ตามใจเจ้าของ เว็บไม่เปิดอะไรให้เอง</span>
    </section>
  )
}

function Target({ label, value, save }: { label: string; value: number; save: (value: number) => Promise<boolean> }) {
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (typed === null) return <button type="button" className={s.textButton} onClick={() => setTyped(String(value))}>เปลี่ยนเกณฑ์</button>
  const next = Number(typed), ok = Number.isInteger(next) && next >= 1 && next <= 100000
  return (
    <form className={s.edit} onSubmit={async e => { e.preventDefault(); if (!ok || busy) return; setBusy(true); if (await save(next)) setTyped(null); setBusy(false) }}>
      <input type="number" inputMode="numeric" min={1} max={100000} value={typed} aria-label={`เกณฑ์ใหม่: ${label}`} onChange={e => setTyped(e.target.value)} />
      <button type="submit" className={s.button} disabled={!ok || busy}>{busy ? 'กำลังบันทึก…' : 'บันทึกเกณฑ์'}</button>
      <button type="button" className={s.textButton} onClick={() => setTyped(null)}>ยกเลิก</button>
    </form>
  )
}
