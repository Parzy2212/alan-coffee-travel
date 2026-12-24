'use client'

import { useState, useEffect } from 'react'
import { GOLD } from '@/components/pos/terminal/helpers'

export function useClock() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const time = now ? now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '--:--'
  const date = now ? now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''
  return { date, time }
}

export function PosClockDisplay() {
  const { date, time } = useClock()
  return (
    <>
      <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>{date}</span>
      <span style={{ color: GOLD, fontWeight: 700, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{time}</span>
    </>
  )
}
