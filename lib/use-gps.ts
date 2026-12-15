'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type GpsFix = { lat: number; lng: number; accuracy: number }
export type GpsStatus = 'idle' | 'loading' | 'ok' | 'denied' | 'unavailable'

export const GPS_DENIED_TEXT = 'เบราว์เซอร์ยังไม่อนุญาตให้ใช้ตำแหน่ง: กดไอคอนซ้ายของช่องที่อยู่เว็บ → ตำแหน่ง → อนุญาต แล้วกดลองใหม่'
export const GPS_UNAVAILABLE_TEXT = 'หาตำแหน่งไม่เจอ: เปิด GPS (ตำแหน่ง) ของเครื่อง หรือขยับไปใกล้หน้าต่าง แล้วกดลองใหม่'

// Keeps watching: the first reading of a phone is often off by hundreds of metres and gets better within seconds.
export function useGps() {
  const [status, setStatus] = useState<GpsStatus>('idle')
  const [fix, setFix] = useState<GpsFix | null>(null)
  const watch = useRef<number | null>(null)

  const stop = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current)
    watch.current = null
  }, [])

  const start = useCallback(() => {
    stop()
    setFix(null)
    if (!navigator.geolocation) { setStatus('unavailable'); return }
    setStatus('loading')
    watch.current = navigator.geolocation.watchPosition(
      p => {
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy })
        setStatus('ok')
      },
      // a reading that already arrived stays valid when a later one fails
      e => setStatus(s => (e.code === e.PERMISSION_DENIED ? 'denied' : s === 'ok' ? s : 'unavailable')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  }, [stop])

  useEffect(() => stop, [stop])
  return { status, fix, start, stop }
}
