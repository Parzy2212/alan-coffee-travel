'use client'

import { useRef, useState } from 'react'
import type { TestModeStartResult } from '@/lib/test-mode'
import { msg, type Msg } from '@/lib/pos-i18n'

export type TestPinProps = {
  onStart: (managerPin: string) => Promise<TestModeStartResult>
  onClose: () => void
}

// The manager PIN that turns test mode on, shared by both looks
export function useTestPin({ onStart, onClose }: TestPinProps) {
  const [pin,     setPin]     = useState('')
  const [err,     setErr]     = useState<Msg | null>(null)
  const [loading, setLoading] = useState(false)
  const inFlight = useRef(false)

  async function submit() {
    if (inFlight.current) return
    if (pin.length !== 4) { setErr(msg('testPinNeed')); return }
    inFlight.current = true
    setLoading(true); setErr(null)
    const r = await onStart(pin)
    inFlight.current = false
    setLoading(false)
    if (r.ok) { onClose(); return }
    setErr({ raw: r.error }); setPin('')
  }

  return { pin, setPin: (v: string) => setPin(v.replace(/\D/g, '').slice(0, 4)), err, loading, submit }
}
