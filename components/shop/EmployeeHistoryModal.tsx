'use client'

import { useEffect, useRef, useState } from 'react'
import { fieldTime, forgotToClockOut, leavingTimeError, shiftTotals, stillOpenTooLong, type WorkShift } from '@/lib/shift-hours'

const OVERLAY: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 1000, backgroundColor: 'rgba(0,0,0,0.7)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
}
const CARD: React.CSSProperties = {
  backgroundColor: 'var(--site-card)', border: '1px solid var(--site-line)',
  borderRadius: 16, padding: 0, width: '100%', maxWidth: 500,
  maxHeight: '85vh', display: 'flex', flexDirection: 'column',
  fontFamily: 'var(--font-body, Inter, sans-serif)',
}

type Shift = WorkShift & { id: string }

interface EmployeeHistoryModalProps {
  employeeId: string
  employeeName: string
  // earnings (minutes x rate) are pay: only the owner gets a rate; null = no earnings shown
  hourlyRate: number | null
  // the database lets only the owner change a shift
  canCorrect: boolean
  onClose: () => void
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
}
function fmtHours(mins: number) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h} ชม. ${m} น.` : `${m} น.`
}

function LeavingTime({ shift, nextIn, onSaved }: { shift: Shift; nextIn?: string; onSaved: (s: Shift) => void }) {
  const [typed, setTyped]   = useState('')
  const [error, setError]   = useState('')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const wrong = leavingTimeError(shift.clocked_in, typed, new Date(), nextIn)
    setError(wrong ?? '')
    if (wrong) return
    setSaving(true)
    const { authClient, dbErrorText } = await import('@/lib/supabase-auth')
    // only while it still carries the mark: another device may have corrected it
    const { data, error: failed } = await authClient.from('employee_shifts')
      .update({ clocked_out: new Date(typed).toISOString() })
      .eq('id', shift.id).eq('clocked_out', shift.clocked_in)
      .select('id, clocked_in, clocked_out, total_minutes').maybeSingle()
    setSaving(false)
    if (failed) setError(`บันทึกไม่ได้: ${dbErrorText(failed)}`)
    else if (!data) setError('ยังไม่ได้บันทึก เวลานี้ถูกแก้จากเครื่องอื่นแล้ว ปิดแล้วเปิดหน้านี้ใหม่')
    else onSaved(data as Shift)
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end', maxWidth: 270 }}>
      <input type="datetime-local" aria-label={`เวลาออกของวันที่ ${fmtDate(shift.clocked_in)}`} value={typed} min={fieldTime(new Date(shift.clocked_in))} max={fieldTime(nextIn ? new Date(nextIn) : new Date())}
        onChange={e => setTyped(e.target.value)}
        style={{ minHeight: 44, padding: '0 8px', borderRadius: 8, border: '1px solid var(--site-ctl)', backgroundColor: 'var(--site-card)', color: 'var(--site-text)', colorScheme: 'dark', fontSize: 13 }} />
      <button type="button" onClick={() => void save()} disabled={saving}
        style={{ minHeight: 44, padding: '0 14px', borderRadius: 8, border: 'none', backgroundColor: 'var(--site-river)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{saving ? 'กำลังบันทึก' : 'บันทึก'}</button>
      {error && <div role="alert" style={{ flexBasis: '100%', color: 'var(--site-bad)', fontSize: 12 }}>{error}</div>}
    </div>
  )
}

export function EmployeeHistoryModal({ employeeId, employeeName, hourlyRate, canCorrect, onClose }: EmployeeHistoryModalProps) {
  const [shifts, setShifts]   = useState<Shift[]>([])
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const overlayRef            = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  useEffect(() => {
    const load = async () => {
      const { authClient, dbErrorText } = await import('@/lib/supabase-auth')
      const since = new Date()
      since.setDate(since.getDate() - 30)
      const { data, error } = await authClient
        .from('employee_shifts')
        .select('id, clocked_in, clocked_out, total_minutes')
        .eq('employee_id', employeeId)
        // however old: one still open (its card points here), and one without a leaving time yet (0 minutes, see shift-hours)
        .or(`clocked_in.gte.${since.toISOString()},clocked_out.is.null,total_minutes.eq.0`)
        .order('clocked_in', { ascending: false })
      if (error) setLoadErr(`โหลดประวัติเวลาทำงานไม่ได้: ${dbErrorText(error)}`)
      setShifts((data as Shift[]) ?? [])
      setLoading(false)
    }
    load()
  }, [employeeId])

  const { done, minutes: totalMinutes, forgotten } = shiftTotals(shifts)
  const totalHours      = totalMinutes / 60
  const totalEarnings   = hourlyRate ? Math.round(totalHours * hourlyRate) : null

  return (
    <div ref={overlayRef} style={OVERLAY} onClick={e => { if (e.target === overlayRef.current) onClose() }}>
      <div style={CARD}>
        {/* Header */}
        <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--site-line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--site-text)' }}>{employeeName}</div>
            <div style={{ fontSize: 12, color: 'var(--site-sec)', marginTop: 2 }}>ประวัติเวลาทำงาน — 30 วันล่าสุด</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 20, cursor: 'pointer', lineHeight: 1, padding: 4 }}>×</button>
        </div>

        {/* Summary */}
        {!loading && !loadErr && (
          <div style={{ padding: '14px 24px', borderBottom: '1px solid var(--site-line)', display: 'flex', gap: 24, flexShrink: 0 }}>
            <div>
              <div style={{ color: 'var(--site-sec)', fontSize: 11, fontWeight: 600, marginBottom: 3 }}>ครั้งที่รู้เวลา</div>
              <div style={{ color: 'var(--site-text)', fontSize: 20, fontWeight: 700 }}>{done}</div>
            </div>
            <div>
              <div style={{ color: 'var(--site-sec)', fontSize: 11, fontWeight: 600, marginBottom: 3 }}>ชั่วโมงรวม</div>
              <div style={{ color: 'var(--site-text)', fontSize: 20, fontWeight: 700 }}>{totalMinutes > 0 ? fmtHours(totalMinutes) : '—'}</div>
            </div>
            {totalEarnings !== null && (
              <div>
                <div style={{ color: 'var(--site-sec)', fontSize: 11, fontWeight: 600, marginBottom: 3 }}>รายได้</div>
                <div style={{ color: 'var(--site-river)', fontSize: 20, fontWeight: 700 }}>{totalEarnings.toLocaleString()} ₭</div>
              </div>
            )}
          </div>
        )}

        {forgotten > 0 && (
          <div role="status" style={{ margin: '12px 24px 0', padding: '10px 14px', borderRadius: 9, border: '1px solid color-mix(in srgb, var(--site-warn) 40%, transparent)', backgroundColor: 'color-mix(in srgb, var(--site-warn) 8%, transparent)', color: 'var(--site-warn)', fontSize: 13, flexShrink: 0 }}>
            ลืมลงเวลาออก {forgotten} ครั้ง ยังไม่นับในชั่วโมงรวม{canCorrect ? ' ใส่เวลาที่ออกจริงด้านล่าง' : ' ให้เจ้าของร้านใส่เวลาที่ออกจริง'}
          </div>
        )}

        {/* Shift list */}
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[1,2,3].map(i => <div key={i} style={{ height: 52, borderRadius: 8, backgroundColor: 'var(--site-raised)' }} />)}
            </div>
          ) : loadErr ? (
            <div role="alert" style={{ margin: 24, padding: '10px 14px', borderRadius: 9, border: '1px solid color-mix(in srgb, var(--site-bad) 30%, transparent)', backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', color: 'var(--site-bad)', fontSize: 13 }}>{loadErr}</div>
          ) : shifts.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--site-sec)', fontSize: 14 }}>
              ยังไม่มีประวัติเวลาทำงาน
            </div>
          ) : (
            <div style={{ padding: '12px 24px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {shifts.map((s, i) => { const lost = !s.clocked_out && stillOpenTooLong(s.clocked_in); return (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: 'var(--site-raised)', borderRadius: 8, border: '1px solid var(--site-line)' }}>
                  <div>
                    <div style={{ color: 'var(--site-sec)', fontSize: 13, fontWeight: 600 }}>{fmtDate(s.clocked_in)}</div>
                    <div style={{ color: 'var(--site-sec)', fontSize: 12, marginTop: 2 }}>
                      {fmtTime(s.clocked_in)} — {forgotToClockOut(s) ? <span style={{ color: 'var(--site-warn)' }}>ลืมลงเวลาออก</span> : s.clocked_out ? fmtTime(s.clocked_out) : lost ? <span style={{ color: 'var(--site-warn)' }}>อาจลืมลงเวลาออก</span> : <span style={{ color: 'var(--site-ok)' }}>ยังทำงานอยู่</span>}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {forgotToClockOut(s) ? (
                      canCorrect && <LeavingTime shift={s} nextIn={shifts[i - 1]?.clocked_in} onSaved={saved => setShifts(list => list.map(x => x.id === saved.id ? saved : x))} />
                    ) : s.total_minutes != null ? (
                      <div style={{ color: 'var(--site-sec)', fontSize: 13, fontWeight: 600 }}>{fmtHours(s.total_minutes)}</div>
                    ) : lost ? (
                      <div style={{ color: 'var(--site-sec)', fontSize: 12, maxWidth: 170 }}>{canCorrect ? 'ใส่เวลาออกได้หลังเข้างานครั้งถัดไป' : 'ยังไม่นับในชั่วโมงรวม'}</div>
                    ) : (
                      <div style={{ color: 'var(--site-ok)', fontSize: 12 }}>ทำงานอยู่</div>
                    )}
                    {s.total_minutes != null && !forgotToClockOut(s) && hourlyRate && (
                      <div style={{ color: 'var(--site-river)', fontSize: 11, marginTop: 1 }}>
                        {Math.round(s.total_minutes / 60 * hourlyRate).toLocaleString()} ₭
                      </div>
                    )}
                  </div>
                </div>
              ) })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
