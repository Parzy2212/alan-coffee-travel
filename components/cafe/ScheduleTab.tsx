'use client'

import { useEffect, useState, useCallback } from 'react'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { BAD, CARD, LINE, MAIN, OK, WARN, tint } from '@/lib/site-colors'
import { dayISO, todayISO, LoadError } from '@/components/cafe/shared'

// ─── Types ────────────────────────────────────────────────────────────────────

type Staff = {
  id: string
  name: string
  name_th: string | null
  avatar_url: string | null
}

type Schedule = {
  id: string
  staff_id: string
  date: string
  shift: Shift
}

type Shift = 'morning' | 'afternoon' | 'evening'

// ─── Constants ────────────────────────────────────────────────────────────────

const SHIFTS: { key: Shift; label: string; icon: string; color: string }[] = [
  { key: 'morning',   label: 'เช้า',  icon: '☀️', color: 'var(--site-warn)' },
  { key: 'afternoon', label: 'บ่าย',  icon: '🌤️', color: 'var(--site-info)' },
  { key: 'evening',   label: 'เย็น',  icon: '🌙', color: 'var(--site-alt)' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getMonday(d: Date): Date {
  const date = new Date(d)
  const day = date.getDay()
  const diff = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + diff)
  date.setHours(0, 0, 0, 0)
  return date
}

function addDays(d: Date, n: number): Date {
  const result = new Date(d)
  result.setDate(result.getDate() + n)
  return result
}

function getWeekDays(monday: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

function shiftLabel(shift: Shift): string {
  if (shift === 'morning')   return 'เช้า☀️'
  if (shift === 'afternoon') return 'บ่าย🌤️'
  return 'เย็น🌙'
}

// ─── Staff Avatar ─────────────────────────────────────────────────────────────

function StaffAvatar({ name, avatarUrl, size = 26 }: { name: string; avatarUrl: string | null; size?: number }) {
  const [err, setErr] = useState(false)
  const ini = name.split(' ').map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase()
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      backgroundColor: tint(MAIN, 13), border: `1px solid ${LINE}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden',
    }}>
      {avatarUrl && !err
        ? <img src={avatarUrl} alt={name} width={size} height={size}
            style={{ width: size, height: size, objectFit: 'cover' }}
            onError={() => setErr(true)} />
        : <span style={{ fontSize: size * 0.4, fontWeight: 700, color: MAIN }}>{ini}</span>}
    </div>
  )
}

// ─── Staff Picker Popup ───────────────────────────────────────────────────────

function StaffPickerPopup({
  staff, assigned, label, saving, error, onToggle, onClose,
  allSchedules, pickerDate, pickerShift,
}: {
  staff: Staff[]
  assigned: string[]
  label: string
  saving: boolean
  error: string
  onToggle: (staffId: string) => void
  onClose: () => void
  allSchedules: Schedule[]
  pickerDate: string
  pickerShift: Shift
}) {
  return (
    <div
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        backgroundColor: 'rgba(0,0,0,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div style={{
        backgroundColor: 'var(--site-card)', border: `1px solid ${tint(MAIN, 27)}`,
        borderRadius: 14, padding: 24, width: 340,
        maxHeight: '72vh', display: 'flex', flexDirection: 'column', gap: 16,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--site-text)' }}>กำหนดพนักงาน</div>
            <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 2 }}>{label}</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 22, cursor: 'pointer', lineHeight: 1, padding: '0 4px' }}>×</button>
        </div>

        {error && <div role="alert" style={{ fontSize: 12, color: BAD }}>{error}</div>}

        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {staff.map(s => {
            const isAssigned = assigned.includes(s.id)
            // Check if staff is assigned to ANOTHER shift on the same day
            const conflictShift = allSchedules.find(
              sc => sc.staff_id === s.id && sc.date === pickerDate && sc.shift !== pickerShift
            )
            return (
              <button key={s.id} onClick={() => !saving && onToggle(s.id)} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                borderRadius: 10, border: `2px solid ${isAssigned ? OK : 'var(--site-line)'}`,
                backgroundColor: isAssigned ? tint(OK, 8) : 'var(--site-raised)',
                cursor: saving ? 'wait' : 'pointer', textAlign: 'left',
                transition: 'all .15s', opacity: saving ? 0.7 : 1,
              }}>
                <StaffAvatar name={s.name} avatarUrl={s.avatar_url} size={34} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-text)' }}>{s.name}</div>
                  {conflictShift && (
                    <div style={{ fontSize: 11, color: WARN, marginTop: 2 }}>
                      ⚠️ {shiftLabel(conflictShift.shift)}
                    </div>
                  )}
                </div>
                {isAssigned && <span style={{ color: OK, fontSize: 18 }}>✓</span>}
              </button>
            )
          })}
          {staff.length === 0 && (
            <div style={{ color: 'var(--site-sec)', fontSize: 13, textAlign: 'center', padding: 24 }}>
              ยังไม่มีพนักงาน
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

// 082: a manager may schedule cashiers only; the owner anyone
const MANAGER_ONLY_CASHIERS = 'ผู้จัดการจัดตารางได้เฉพาะแคชเชียร์ พนักงานคนอื่นให้เจ้าของร้านจัด'
function scheduleErrText(error: { code?: string; message: string }): string {
  return error.code === '42501' ? MANAGER_ONLY_CASHIERS : dbErrorText(error)
}

export default function ScheduleTab() {
  const [staff,       setStaff]       = useState<Staff[]>([])
  const [schedules,   setSchedules]   = useState<Schedule[]>([])
  const [loading,     setLoading]     = useState(true)
  const [weekStart,   setWeekStart]   = useState<Date>(() => getMonday(new Date()))
  const [picker,      setPicker]      = useState<{ date: string; shift: Shift } | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [copyingWeek, setCopyingWeek] = useState(false)
  const [loadErr,     setLoadErr]     = useState('')
  const [saveErr,     setSaveErr]     = useState('')

  const weekDays = getWeekDays(weekStart)

  const loadData = useCallback(async () => {
    setLoading(true)
    const days = getWeekDays(weekStart)
    const startDate = dayISO(days[0])
    const endDate   = dayISO(days[6])

    const [staffRes, schedRes] = await Promise.all([
      authClient.from('staff').select('id, name, name_th, avatar_url')
        .eq('is_active', true).order('name'),
      authClient.from('staff_schedules').select('id, staff_id, date, shift')
        .gte('date', startDate).lte('date', endDate),
    ])
    const err = staffRes.error ?? schedRes.error
    setLoadErr(err ? dbErrorText(err) : '')

    setStaff((staffRes.data ?? []) as Staff[])
    setSchedules((schedRes.data ?? []) as Schedule[])
    setLoading(false)
  }, [weekStart])

  useEffect(() => { loadData() }, [loadData])

  function prevWeek() {
    setWeekStart(prev => addDays(prev, -7))
  }
  function nextWeek() {
    setWeekStart(prev => addDays(prev, 7))
  }
  function goToday() {
    setWeekStart(getMonday(new Date()))
  }

  function getAssigned(date: string, shift: Shift): { schedId: string; s: Staff }[] {
    return schedules
      .filter(sc => sc.date === date && sc.shift === shift)
      .map(sc => ({ schedId: sc.id, s: staff.find(st => st.id === sc.staff_id)! }))
      .filter(x => x.s != null)
  }

  async function toggleStaff(staffId: string) {
    if (!picker || saving) return
    const { date, shift } = picker
    const existing = schedules.find(sc => sc.staff_id === staffId && sc.date === date && sc.shift === shift)

    setSaving(true); setSaveErr('')
    if (existing) {
      // row security refuses by deleting 0 rows without an error, so ask for the row back
      const { data: gone, error } = await authClient.from('staff_schedules').delete().eq('id', existing.id).select('id')
      if (error) setSaveErr(`เอาออกจากกะไม่สำเร็จ: ${scheduleErrText(error)}`)
      else if (!gone?.length) { setSaveErr(`เอาออกจากกะไม่สำเร็จ: กะนี้อาจถูกเอาออกไปแล้วจากเครื่องอื่น หรือบัญชีนี้ไม่มีสิทธิ์ (${MANAGER_ONLY_CASHIERS})`); void loadData() }
      else setSchedules(prev => prev.filter(sc => sc.id !== existing.id))
    } else {
      const { data, error } = await authClient
        .from('staff_schedules')
        .insert({ staff_id: staffId, date, shift })
        .select('id, staff_id, date, shift')
        .single()
      if (error) setSaveErr(`ลงกะไม่สำเร็จ: ${scheduleErrText(error)}`)
      else setSchedules(prev => [...prev, data as Schedule])
    }
    setSaving(false)
  }

  async function copyPrevWeek() {
    setCopyingWeek(true)
    const prevWeekStart = addDays(weekStart, -7)
    const prevDays = getWeekDays(prevWeekStart)
    const prevStart = dayISO(prevDays[0])
    const prevEnd   = dayISO(prevDays[6])
    setSaveErr('')
    const { data: prevSchedules, error: readErr } = await authClient
      .from('staff_schedules').select('staff_id, date, shift')
      .gte('date', prevStart).lte('date', prevEnd)
    if (readErr) { setSaveErr(`คัดลอกไม่สำเร็จ: ${scheduleErrText(readErr)}`); setCopyingWeek(false); return }
    if (!prevSchedules || prevSchedules.length === 0) { setCopyingWeek(false); return }
    // Map each prev schedule to current week (add 7 days)
    const toInsert = prevSchedules.map((s: { staff_id: string; date: string; shift: string }) => ({
      staff_id: s.staff_id,
      date: dayISO(addDays(new Date(s.date + 'T00:00:00'), 7)),
      shift: s.shift,
    }))
    // Only insert ones that don't already exist
    let failed = 0
    let firstErr: { code?: string; message: string } | null = null
    for (const row of toInsert) {
      const exists = schedules.find(sc => sc.staff_id === row.staff_id && sc.date === row.date && sc.shift === row.shift)
      if (!exists) {
        const { error } = await authClient.from('staff_schedules').insert(row)
        if (error) { failed++; firstErr ??= error }
      }
    }
    if (firstErr) setSaveErr(`คัดลอกไม่ครบ ${failed} กะ: ${scheduleErrText(firstErr)}`)
    await loadData()
    setCopyingWeek(false)
  }

  const pickerAssigned = picker
    ? schedules.filter(sc => sc.date === picker.date && sc.shift === picker.shift).map(sc => sc.staff_id)
    : []

  const today = todayISO()

  const weekLabel = `${weekDays[0].toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} – ${weekDays[6].toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}`

  const pickerShift = picker ? SHIFTS.find(s => s.key === picker.shift) : null
  const pickerDay = picker
    ? new Date(picker.date + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' })
    : ''

  // Summary stats
  const allSlots = weekDays.length * SHIFTS.length // 21
  let staffedSlots = 0
  let understaffedSlots = 0
  let emptySlots = 0
  const uniqueStaffIds = new Set<string>()

  weekDays.forEach(day => {
    const ds = dayISO(day)
    SHIFTS.forEach(sh => {
      const assigned = getAssigned(ds, sh.key)
      if (assigned.length === 0) {
        emptySlots++
      } else if (assigned.length === 1) {
        staffedSlots++
        understaffedSlots++
        assigned.forEach(a => uniqueStaffIds.add(a.s.id))
      } else {
        staffedSlots++
        assigned.forEach(a => uniqueStaffIds.add(a.s.id))
      }
    })
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

      {picker && (
        <StaffPickerPopup
          staff={staff}
          assigned={pickerAssigned}
          label={`${pickerDay} · ${pickerShift?.icon} ${pickerShift?.label}`}
          saving={saving}
          error={saveErr}
          onToggle={toggleStaff}
          onClose={() => { if (!saving) { setPicker(null); setSaveErr('') } }}
          allSchedules={schedules}
          pickerDate={picker.date}
          pickerShift={picker.shift}
        />
      )}

      {saveErr && !picker && (
        <div role="alert" style={{ padding: 12, borderRadius: 10, border: `1px solid ${tint(BAD, 27)}`, backgroundColor: tint(BAD, 6), color: BAD, fontSize: 13 }}>
          {saveErr}
        </div>
      )}

      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--site-text)' }}>ตารางงานประจำสัปดาห์</div>
          <div style={{ fontSize: 12, color: 'var(--site-sec)', marginTop: 3 }}>{weekLabel}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={prevWeek} style={navBtn}>← ก่อนหน้า</button>
          <button onClick={goToday}  style={{ ...navBtn, color: MAIN, borderColor: tint(MAIN, 27) }}>วันนี้</button>
          <button onClick={nextWeek} style={navBtn}>ถัดไป →</button>
          <button
            onClick={() => void copyPrevWeek()}
            // with this week unread, what is already in it is unknown: a copy would double shifts
            disabled={copyingWeek || loading || !!loadErr}
            style={{
              ...navBtn,
              color: copyingWeek ? 'var(--site-sec)' : MAIN,
              borderColor: tint(MAIN, 20),
              backgroundColor: tint(MAIN, 3),
              opacity: copyingWeek ? 0.7 : 1,
              cursor: copyingWeek ? 'wait' : 'pointer',
            }}>
            {copyingWeek ? 'กำลังคัดลอก...' : '📋 คัดลอกสัปดาห์ที่แล้ว'}
          </button>
        </div>
      </div>

      {/* Shift legend */}
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        {SHIFTS.map(s => (
          <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--site-sec)' }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: s.color, display: 'inline-block' }} />
            {s.icon} {s.label}
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: BAD }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: tint(BAD, 25), border: `1px solid ${BAD}`, display: 'inline-block' }} />
          ขาดพนักงาน
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--site-warn)' }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: 'color-mix(in srgb, var(--site-warn) 30%, transparent)', border: '1px solid color-mix(in srgb, var(--site-warn) 50%, transparent)', display: 'inline-block' }} />
          คนเดียว
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: OK }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: tint(OK, 13), border: `1px solid ${tint(OK, 20)}`, display: 'inline-block' }} />
          ครบ
        </div>
      </div>

      {loading ? (
        <div style={{ color: 'var(--site-sec)', fontSize: 13, padding: '20px 0' }}>กำลังโหลด...</div>
      ) : loadErr ? (
        // an empty grid would read as "nobody works this week"
        <LoadError what="ตารางงาน" error={loadErr} onRetry={() => void loadData()} />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, width: 110 }}>วัน</th>
                {SHIFTS.map(s => (
                  <th key={s.key} style={{ ...thStyle, color: s.color }}>
                    {s.icon} {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weekDays.map(day => {
                const ds      = dayISO(day)
                const isToday = ds === today
                const dayLabel = day.toLocaleDateString('th-TH', {
                  weekday: 'short', day: 'numeric', month: 'short',
                })

                return (
                  <tr key={ds} style={{ backgroundColor: isToday ? tint(MAIN, 4) : undefined }}>
                    {/* Day label */}
                    <td style={{
                      ...tdStyle,
                      borderLeft: isToday ? `3px solid ${MAIN}` : '3px solid transparent',
                      fontWeight: isToday ? 700 : 400,
                      color: isToday ? MAIN : 'var(--site-sec)',
                      fontSize: 12,
                    }}>
                      {dayLabel}
                      {isToday && (
                        <div style={{ fontSize: 9, color: MAIN, marginTop: 2 }}>
                          วันนี้
                        </div>
                      )}
                    </td>

                    {/* Shift cells */}
                    {SHIFTS.map(shift => {
                      const assigned = getAssigned(ds, shift.key)
                      const cnt = assigned.length

                      let cellBg: string
                      let cellBorder: string
                      if (cnt === 0) {
                        cellBg = tint(BAD, 4)
                        cellBorder = `1px solid ${tint(BAD, 13)}`
                      } else if (cnt === 1) {
                        cellBg = tint(WARN, 6)
                        cellBorder = `1px solid ${tint(WARN, 18)}`
                      } else {
                        cellBg = tint(OK, 3)
                        cellBorder = `1px solid ${tint(OK, 9)}`
                      }

                      return (
                        <td key={shift.key} style={{
                          ...tdStyle,
                          backgroundColor: cellBg,
                          border: cellBorder,
                        }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minHeight: 34, alignItems: 'flex-start' }}>
                            {assigned.map(({ schedId, s }) => (
                              <button
                                key={schedId}
                                onClick={() => setPicker({ date: ds, shift: shift.key })}
                                title={`คลิกเพื่อแก้ไข — ${s.name}`}
                                style={{
                                  display: 'flex', alignItems: 'center', gap: 5,
                                  padding: '3px 9px 3px 5px', borderRadius: 99,
                                  backgroundColor: tint(shift.color, 13),
                                  border: `1px solid ${tint(shift.color, 27)}`,
                                  cursor: 'pointer',
                                  background: 'none',
                                }}
                              >
                                <StaffAvatar name={s.name} avatarUrl={s.avatar_url} size={18} />
                                <span style={{ fontSize: 11, color: 'var(--site-text)', fontWeight: 500 }}>{s.name}</span>
                              </button>
                            ))}
                            <button
                              onClick={() => setPicker({ date: ds, shift: shift.key })}
                              title="เพิ่มพนักงาน"
                              aria-label={`เพิ่มพนักงาน ${dayLabel} ${shift.label}`}
                              style={{
                                width: 44, height: 44, borderRadius: '50%',
                                border: `1px dashed ${tint(shift.color, 33)}`,
                                backgroundColor: 'transparent',
                                color: shift.color,
                                fontSize: 16, lineHeight: 1, cursor: 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >+</button>
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Summary footer */}
      {!loading && !loadErr && (
        <div style={{
          padding: '14px 18px', borderRadius: 10,
          backgroundColor: CARD, border: `1px solid ${LINE}`,
          fontSize: 12, color: 'var(--site-sec)',
          display: 'flex', gap: 28, flexWrap: 'wrap',
        }}>
          <span>
            ช่วงที่มีพนักงาน:{' '}
            <strong style={{ color: OK }}>{staffedSlots}</strong>{' '}/ {allSlots}
          </span>
          <span>
            ไม่ครบ (คนเดียว):{' '}
            <strong style={{ color: understaffedSlots > 0 ? 'var(--site-warn)' : OK }}>
              {understaffedSlots}
            </strong>{' '}ช่วง
          </span>
          <span>
            ว่างเปล่า:{' '}
            <strong style={{ color: emptySlots > 0 ? BAD : OK }}>
              {emptySlots}
            </strong>{' '}ช่วง
          </span>
          <span>
            พนักงานที่ทำงานสัปดาห์นี้:{' '}
            <strong style={{ color: 'var(--site-text)' }}>{uniqueStaffIds.size}</strong>{' '}คน
          </span>
        </div>
      )}
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const navBtn: React.CSSProperties = {
  padding: '7px 14px', borderRadius: 8,
  border: '1px solid var(--site-line)',
  backgroundColor: 'var(--site-raised)',
  color: 'var(--site-sec)', fontSize: 12,
  cursor: 'pointer',
}

const thStyle: React.CSSProperties = {
  padding: '12px 14px', textAlign: 'left',
  fontSize: 10, fontWeight: 700, 
  color: 'var(--site-sec)',
  borderBottom: '1px solid var(--site-line)',
}

const tdStyle: React.CSSProperties = {
  padding: '10px 12px',
  verticalAlign: 'top',
  border: '1px solid var(--site-line)',
}
