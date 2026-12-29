'use client'

import { useState } from 'react'
import type { ActiveEmployee } from '@/lib/active-employee'
import { useLang } from '@/contexts/LanguageContext'
import { msg, say, t, type Msg } from '@/lib/pos-i18n'
import { NETWORK_TIMEOUT_MS } from '@/components/pos/terminal/helpers'

const GOLD = '#c9a84c'

export interface ActiveEmployeeBadgeProps {
  employee: ActiveEmployee
  onClockOut: () => void
}

// 4xx: the server works and said no. Anything else without the expected answer (nothing, a broken server, the login
// page of a Wi-Fi with status 200) means that the PIN screen would not work either.
const isRefusal = (status: number) => status >= 400 && status < 500

async function serverWorks() {
  const { authClient } = await import('@/lib/supabase-auth')
  const { data, status } = await authClient.from('employee_shifts').select('id').limit(1).retry(false).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
  return Array.isArray(data) || isRefusal(status)
}

// Leaving the shift, with the choice to retry or leave unsaved; shared by both looks
export function useClockOut({ employee, onClockOut }: ActiveEmployeeBadgeProps) {
  const [confirming, setConfirming] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<Msg | null>(null)
  const { lang } = useLang()
  const [noAnswer, setNoAnswer] = useState(false)

  const failNoAnswer = () => { setNoAnswer(true); setErr(msg('outFailed', { d: msg('noNetOrAnswer') })) }
  // while it is saving the answer must be seen, or a failed clock-out would go unnoticed
  const close = () => { if (loading) return; setErr(null); setConfirming(false) }

  // Leaving ends at the PIN screen, which needs the server: without an answer the till would be locked until the
  // internet is back. So the server is asked first, also when it answered a moment ago.
  const leaveUnsaved = async () => {
    setLoading(true)
    const works = await serverWorks()
    setLoading(false)
    if (!works) { failNoAnswer(); return }
    setErr(null); setConfirming(false)
    onClockOut()
  }

  // A shift left open is closed as 0 minutes at the next PIN entry, so the hours would be lost:
  // a failed save is shown and the cashier chooses to retry or to leave without saving.
  const handleClockOut = async () => {
    if (!employee.shiftId) { await leaveUnsaved(); return }
    setLoading(true); setErr(null); setNoAnswer(false)
    const { authClient } = await import('@/lib/supabase-auth')
    // asked at the same time, so that the cashier does not wait twice when nothing answers
    const working = serverWorks()
    const { data, error, status } = await authClient
      .rpc('pos_shift_end', { p_shift_id: employee.shiftId })
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    const res = data as { success?: boolean; error?: string } | null
    if (!isRefusal(status) && typeof res?.success !== 'boolean') {
      const works = await working
      setLoading(false)
      // only the saving got no answer: the next person can still take over
      if (works) setErr(msg('outFailed', { d: msg('noAnswer') })); else failNoAnswer()
      return
    }
    setLoading(false)
    if (error) {
      // a refusal without a code is not from the database
      setErr(error.code === '42501' ? msg('outNoRight') : msg('outFailed', { d: error.code ? { raw: error.message } : msg('noAnswer') }))
      return
    }
    // ALREADY_CLOCKED_OUT = closed on another device: the hours are saved, so leaving is fine
    if (!res?.success && res?.error !== 'ALREADY_CLOCKED_OUT') { setErr(msg('outFailed', { d: res?.error ?? '?' })); return }
    onClockOut()
  }

  return { confirming, setConfirming, loading, err: err && say(err, lang), noAnswer, close, leaveUnsaved, handleClockOut }
}

export function ActiveEmployeeBadge({ employee, onClockOut }: ActiveEmployeeBadgeProps) {
  const { confirming, setConfirming, loading, err, noAnswer, close, leaveUnsaved, handleClockOut } = useClockOut({ employee, onClockOut })
  const { lang } = useLang()

  const initial = employee.name.trim()[0]?.toUpperCase() ?? '?'
  const roleLabel = employee.role === 'manager' ? 'ผู้จัดการ' : 'พนักงาน'

  const clockedIn = new Date(employee.clockedInAt)
  const timeStr = clockedIn.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })

  if (confirming) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {err
          // under the top bar (56 px): inside it there is no room for a sentence
          ? <span role="alert" style={{
              position: 'fixed', top: 56, left: 0, right: 0, zIndex: 40, padding: '10px 20px',
              backgroundColor: '#2a1414', borderBottom: '1px solid rgba(255,107,107,0.4)', color: '#ff8080', fontSize: 14,
            }}>{err} {t(noAnswer ? 'leaveNoNet' : 'leaveWarn', lang)}</span>
          : <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13 }}>เลิกงาน?</span>}
        <button
          onClick={handleClockOut}
          disabled={loading}
          style={{
            padding: '0 12px', height: 32, borderRadius: 6, border: 'none',
            backgroundColor: '#ff6b6b', color: 'white', fontSize: 13, fontWeight: 700,
            cursor: loading ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
          }}
        >
          {loading ? '...' : err ? 'ลองใหม่' : 'ยืนยัน'}
        </button>
        {err && !noAnswer && (
          <button
            onClick={leaveUnsaved}
            disabled={loading}
            style={{
              padding: '0 12px', height: 32, borderRadius: 6,
              border: '1px solid rgba(255,107,107,0.4)', backgroundColor: 'transparent',
              color: '#ff8080', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            ออกโดยไม่บันทึก
          </button>
        )}
        <button
          onClick={close}
          disabled={loading}
          style={{
            padding: '0 12px', height: 32, borderRadius: 6,
            border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)',
            color: 'rgba(255,255,255,0.5)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          ยกเลิก
        </button>
      </div>
    )
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      title={`${employee.name} (${roleLabel}) — เข้างาน ${timeStr} — กดเพื่อเลิกงาน`}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '0 12px', height: 36, borderRadius: 8,
        border: `1px solid ${GOLD}44`,
        backgroundColor: `${GOLD}10`,
        cursor: 'pointer', fontFamily: 'inherit',
        transition: 'background-color 0.15s',
      }}
      onMouseEnter={e => (e.currentTarget.style.backgroundColor = `${GOLD}1a`)}
      onMouseLeave={e => (e.currentTarget.style.backgroundColor = `${GOLD}10`)}
    >
      <div style={{
        width: 22, height: 22, borderRadius: '50%',
        backgroundColor: `${GOLD}25`, border: `1px solid ${GOLD}55`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}>
        <span style={{ color: GOLD, fontSize: 11, fontWeight: 700 }}>{initial}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <span style={{ color: GOLD, fontSize: 12, fontWeight: 700, lineHeight: 1.2 }}>{employee.name}</span>
        <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: 10, lineHeight: 1.2 }}>เข้า {timeStr}</span>
      </div>
    </button>
  )
}
