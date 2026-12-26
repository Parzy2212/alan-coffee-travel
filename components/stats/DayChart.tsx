import type { Report } from './types'
import { dayName, number } from './words'
import s from './stats.module.css'

type Bar = { label: string; value: number; contacts: number }

// 90 bars do not fit a phone: a long period is drawn by week
function bars(days: Report['days']): Bar[] {
  const size = days.length > 31 ? 7 : 1
  const out: Bar[] = []
  for (let end = days.length; end > 0; end -= size) {
    const part = days.slice(Math.max(0, end - size), end)
    out.unshift({ label: dayName(part[0].day), value: part.reduce((n, d) => n + d.visitors, 0), contacts: part.reduce((n, d) => n + d.contacts, 0) })
  }
  return out
}

export function DayChart({ days }: { days: Report['days'] }) {
  const data = bars(days), weekly = days.length > 31
  const max = Math.max(1, ...data.map(d => d.value))
  const W = 340, H = 180, top = 20, bottom = 24, slot = W / data.length, width = Math.min(34, slot - 3), plot = H - top - bottom
  const every = data.length <= 7 ? 1 : Math.ceil(data.length / 4)
  return (
    <figure className={s.chart}>
      <figcaption><b>ผู้เข้าชม{weekly ? 'รายสัปดาห์' : 'รายวัน'}</b><span className={s.how}>{weekly ? 'แต่ละแท่งคือผลรวมผู้เข้าชมรายวันของ 7 วัน ตัวเลขใต้แท่งคือวันแรกของช่วง' : 'ความสูงคือจำนวนคนของวันนั้น (เวลาเวียงจันทน์)'}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`กราฟผู้เข้าชม สูงสุด ${number(max)} คน ดูตัวเลขทุกแท่งได้ในตารางข้างล่าง`}>
        <line x1="0" x2={W} y1={H - bottom} y2={H - bottom} className={s.axis} />
        {data.map((d, i) => {
          const x = i * slot + (slot - width) / 2, h = Math.round(d.value / max * plot), y = H - bottom - h
          const labelled = data.length <= 14 || d.value === max || i === data.length - 1
          return (
            <g key={d.label}>
              <title>{`${d.label}: ${number(d.value)} คน`}</title>
              {h > 0 && <rect x={x} y={y} width={width} height={h} rx={Math.min(3, width / 2)} className={s.bar} />}
              {labelled && d.value > 0 && <text x={x + width / 2} y={y - 5} textAnchor="middle" className={s.value}>{number(d.value)}</text>}
              {(data.length - 1 - i) % every === 0 && <text x={Math.min(W - 24, Math.max(24, x + width / 2))} y={H - 7} textAnchor="middle" className={s.tick}>{d.label}</text>}
            </g>
          )
        })}
      </svg>
      <details className={s.more}>
        <summary>ดูเป็นตาราง</summary>
        <table className={s.table}>
          <thead><tr><th scope="col">{weekly ? 'สัปดาห์เริ่ม' : 'วัน'}</th><th scope="col">ผู้เข้าชม</th><th scope="col">ติดต่อ</th></tr></thead>
          <tbody>{[...data].reverse().map(d => <tr key={d.label}><th scope="row">{d.label}</th><td>{number(d.value)}</td><td>{number(d.contacts)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}
