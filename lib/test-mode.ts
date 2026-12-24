import { useCallback, useEffect, useRef, useState } from 'react'
import { authClient, isNotShopStaff, NOT_SHOP_STAFF_TEXT } from '@/lib/supabase-auth'
import { BAD_MANAGER_PIN } from '@/lib/employee-pin'
import { serverNotReached } from '@/components/pos/terminal/helpers'

// Holds the end time of the test window THIS device opened. The window itself lives in the
// database (060, per shop), so another tablet never turns test mode on just because one is open.
const LS_KEY = 'pos_test_mode'

function readUntil(): number {
  try { return Date.parse(localStorage.getItem(LS_KEY) ?? '') || 0 } catch { return 0 }
}
function writeUntil(iso: string | null) {
  try {
    if (iso) localStorage.setItem(LS_KEY, iso)
    else localStorage.removeItem(LS_KEY)
  } catch { /* private mode: test mode then lasts only until the page reloads */ }
}

export function testModeLocallyOn(): boolean {
  return typeof window !== 'undefined' && readUntil() > Date.now()
}

export type TestModeStartResult = { ok: true } | { ok: false; error: string }

export function useTestMode(shopId: string | null) {
  const [until, setUntil] = useState(0)
  const [ended, setEnded] = useState(false)
  // the question asked on load is void once practice mode was turned on, off or ran out meanwhile
  const asking = useRef(false)

  const off = useCallback(() => { asking.current = false; writeUntil(null); setUntil(0); setEnded(false) }, [])
  // Ended without anyone here turning it off. The next bill would be real, so the POS asks first (PracticeEnded);
  // the past time stays stored until then, so a reload asks again.
  const expire = useCallback(() => { asking.current = false; writeUntil(new Date().toISOString()); setUntil(0); setEnded(true) }, [])

  // At once, not when the shop is known: on a slow line a practice bill could be held or changed as a real one before.
  // Until the server answers, a bill is still practice; it refuses the bill if the window is closed.
  useEffect(() => {
    const mine = readUntil()
    if (!mine) return
    if (mine <= Date.now()) expire(); else setUntil(mine)
  }, [expire])

  useEffect(() => {
    if (!shopId || readUntil() <= Date.now()) return
    let alive = true
    asking.current = true
    authClient.rpc('pos_test_mode_state', { p_shop_id: shopId }).then(({ data, error, status }) => {
      if (!alive || !asking.current) return
      asking.current = false
      // no reply says nothing about the window: practice goes on, and the server still judges every bill (060)
      if (error && serverNotReached(status)) return
      const on = !error && (data as { on?: boolean } | null)?.on === true
      if (!on) expire()
    })
    return () => { alive = false }
  }, [shopId, expire])

  useEffect(() => {
    if (!until) return
    const t = setTimeout(expire, Math.max(until - Date.now(), 0))
    return () => clearTimeout(t)
  }, [until, expire])

  const start = useCallback(async (managerPin: string): Promise<TestModeStartResult> => {
    if (!shopId) return { ok: false, error: 'ยังไม่รู้ว่าเป็นร้านไหน รอสักครู่' }
    const { data, error } = await authClient.rpc('pos_test_mode_start', { p_shop_id: shopId, p_manager_pin: managerPin })
    if (error) return { ok: false, error: isNotShopStaff(error.message) ? NOT_SHOP_STAFF_TEXT : /fetch|network|timeout|abort/i.test(error.message) ? 'ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่' : error.message }
    const r = data as { ok: boolean; until?: string; error?: string; wait?: number }
    if (!r.ok || !r.until) {
      return { ok: false, error: r.error === 'locked' ? `ใส่ PIN ผิดหลายครั้ง รอ ${r.wait ?? 60} วินาที` : BAD_MANAGER_PIN }
    }
    asking.current = false
    writeUntil(r.until)
    setUntil(Date.parse(r.until)); setEnded(false)
    return { ok: true }
  }, [shopId])

  // ask: items made during practice are still on the bill, so the cashier says what they are (PracticeEnded)
  const stop = useCallback(async (ask: boolean) => {
    if (ask) expire(); else off()
    if (!shopId) return
    // Safe to ignore a failure here: this device already stopped sending test bills, and the
    // window only lets a device that asks for a test bill have one; it ends by itself (30 min).
    await authClient.rpc('pos_test_mode_stop', { p_shop_id: shopId })
  }, [shopId, off, expire])

  return { enabled: until > 0, until, ended, start, stop, off, expire }
}
