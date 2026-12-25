'use client'

import { useEffect, useRef } from 'react'

// two taps closer than this, in time and place, are one double tap (500 ms is the Windows default)
const DOUBLE_TAP_MS = 500
const DOUBLE_TAP_PX = 30

// A window that opens or closes on the first of two quick taps would let the second one press whatever is at that place
// now: over the payment window that can be the button that takes the money. A quick tap somewhere else is a real one.
// `open` names what is open now
export function useOneTap(open: string) {
  const now = useRef(open)
  useEffect(() => { now.current = open }, [open])

  useEffect(() => {
    let last: { x: number; y: number; at: number; open: string } | null = null
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0) return // Enter or Space on a button
      const again = last && e.timeStamp - last.at < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_TAP_PX
      if (last && again && last.open !== now.current) {
        last.at = e.timeStamp
        e.preventDefault()
        e.stopPropagation()
        return
      }
      last = { x: e.clientX, y: e.clientY, at: e.timeStamp, open: now.current }
    }
    window.addEventListener('click', onClick, true)
    return () => window.removeEventListener('click', onClick, true)
  }, [])
}
