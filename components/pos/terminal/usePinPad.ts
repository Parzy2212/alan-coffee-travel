'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { pinErrorText, pinWaitText } from '@/lib/employee-pin'
import type { ActiveEmployee } from '@/lib/active-employee'

export const PIN_LENGTH = 4

export interface PinPadProps {
  shopId: string
  onClockIn: (emp: ActiveEmployee) => void
}

type PadStatus = 'idle' | 'checking' | 'error' | 'success'

type ShiftStart =
  | { success: true; employee: { id: string; name: string; role: string; photo_url: string | null }; shift_id: string; clocked_in: string; closed_open_shifts: number }
  | { success: false; error: 'PIN_WRONG'; locked_seconds: number }

// Keys, server check and shift start of the PIN screen, shared by both looks
export function usePinPad({ shopId, onClockIn }: PinPadProps) {
  const [pin, setPin]         = useState('')
  const [status, setStatus]   = useState<PadStatus>('idle')
  const [employeeName, setEmployeeName] = useState('')
  const [shake, setShake]     = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const submitLock            = useRef(false)

  const handleKey = useCallback((key: string) => {
    if (status === 'checking' || status === 'success') return
    if (key === '⌫') {
      setPin(p => p.slice(0, -1))
      if (status === 'error') setStatus('idle')
      return
    }
    if (!/^[0-9]$/.test(key)) return
    setPin(p => {
      const next = p.length < PIN_LENGTH ? p + key : p
      return next
    })
    if (status === 'error') setStatus('idle')
  }, [status])

  // Physical keyboard support
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') handleKey('⌫')
      else if (/^[0-9]$/.test(e.key)) handleKey(e.key)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleKey])

  // Auto-submit when 4 digits entered
  useEffect(() => {
    if (pin.length !== PIN_LENGTH || submitLock.current) return
    submitLock.current = true

    const verify = async () => {
      setStatus('checking')
      const { authClient } = await import('@/lib/supabase-auth')
      // the server checks the PIN and opens (or continues today's) shift in one step
      const { data, error } = await authClient.rpc('pos_shift_start', { p_shop_id: shopId, p_pin: pin })
        .abortSignal(AbortSignal.timeout(10000))
      const res = error ? null : data as ShiftStart
      if (!res?.success) {
        const text = error
          ? error.code === '42501'
            ? 'บัญชีบนเครื่องนี้ไม่มีสิทธิ์เข้างานของร้านนี้ (หลุดจากระบบ หรือบัญชีถูกปิด) ให้ผู้จัดการเข้าสู่ระบบใหม่ด้วยบัญชีแคชเชียร์ของร้าน'
            : pinErrorText(error)
          : res && res.locked_seconds > 0 ? `PIN ไม่ถูกต้อง ใส่ผิดหลายครั้ง รอ ${pinWaitText(res.locked_seconds)} แล้วลองใหม่` : null
        setProblem(text)
        setStatus('error')
        setShake(true)
        setTimeout(() => setShake(false), 600)
        // a lock or network message stays until the next key press; "wrong PIN" clears itself.
        // Clear the dots at once for those, so a key pressed right away isn't wiped by the delayed clear.
        if (text) setPin('')
        else setTimeout(() => { setPin(''); setStatus('idle') }, 800)
        submitLock.current = false
        return
      }

      const emp = res.employee
      setStatus('success')
      setEmployeeName(emp.name)
      const vientianeDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
      // POSClient asks for the PIN again when this time is not "today" on the device clock, so a
      // device clock set to another day must not get the server time, or it would ask every minute
      const serverIn = new Date(res.clocked_in)
      const clockedInAt = vientianeDay(serverIn) === vientianeDay(new Date()) ? res.clocked_in : new Date().toISOString()

      setTimeout(() => {
        onClockIn({
          id:          emp.id,
          name:        emp.name,
          role:        emp.role,
          shiftId:     res.shift_id,
          clockedInAt,
          shopId,
        })
        submitLock.current = false
      }, 1200)
    }

    verify()
  }, [pin, shopId, onClockIn])

  return { pin, status, employeeName, shake, problem, handleKey }
}
