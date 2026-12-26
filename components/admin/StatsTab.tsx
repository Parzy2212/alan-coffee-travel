import { useEffect, useState, type ReactNode } from 'react'
import { Dashboard } from '@/components/stats/Dashboard'
import { useStats } from '@/components/stats/useStats'
import { OFF_KEY } from '@/lib/site-stats'
import { Box, Chips, ErrorBox, Toggle } from './ui'
import s from './admin.module.css'

const PERIODS = [{ key: '1', label: 'วันนี้' }, { key: '7', label: '7 วัน' }, { key: '30', label: '30 วัน' }, { key: '90', label: '90 วัน' }] as const

// the owner's own visits are left out on each device where this is on
function OwnDevice() {
  const [off, setOff] = useState<boolean | null>(null)
  const [refused, setRefused] = useState(false)
  useEffect(() => { try { setOff(localStorage.getItem(OFF_KEY) === '1') } catch { setRefused(true) } }, [])
  function change(on: boolean) {
    try {
      if (on) localStorage.setItem(OFF_KEY, '1'); else localStorage.removeItem(OFF_KEY)
      setOff(on)
    } catch { setRefused(true) }
  }
  if (refused) return <Box kind="wa" title="เบราว์เซอร์นี้จำการตั้งค่าไม่ได้ (เช่น โหมดส่วนตัว) การเข้าเว็บจากหน้าต่างนี้อาจถูกนับ" />
  return off === null ? null : <Toggle label="ไม่นับเครื่องนี้" hint="เปิดบนทุกเครื่องของเรา (เบราว์เซอร์ที่ใช้ดูหน้าเว็บ) จะได้เห็นเฉพาะคนอื่น" on={off} onChange={change} />
}

export function StatsTab({ header }: { header: ReactNode }) {
  const [days, setDays] = useState<'1' | '7' | '30' | '90'>('7')
  const stats = useStats('travel', Number(days))
  return (
    <>
      {header}
      <div className={s.body}>
        <Chips picked={[days]} onPick={setDays} options={[...PERIODS]} />
        <OwnDevice />
        {stats.targetError ? <ErrorBox title="ยังไม่ได้บันทึกเกณฑ์" error={stats.targetError} /> : null}
        {stats.loading ? <p className={s.empty} role="status">กำลังโหลด…</p>
          : stats.report ? <Dashboard report={stats.report} onTarget={stats.setTarget} />
          : <ErrorBox title="อ่านสถิติไม่ได้ จึงยังไม่แสดงตัวเลข" error={stats.error} />}
        <button type="button" className={s.bt} disabled={stats.loading} onClick={() => void stats.reload()}>โหลดใหม่</button>
      </div>
    </>
  )
}
