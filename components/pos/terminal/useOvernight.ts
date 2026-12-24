'use client'

import { useCallback, useEffect, useState } from 'react'
import { authClient } from '@/lib/supabase-auth'
import { NETWORK_TIMEOUT_MS } from '@/components/pos/terminal/helpers'

// The drawer shift left open since an earlier day. The database refuses the sale then (089); this lets the POS
// say so before the customer pays. null = nothing to close, also on a database without 089.
export type Overnight = { session_id: string; opened_at: string; opened_by: string | null; skipped_by: string | null }

const cacheKey = (shopId: string) => `pos_overnight_${shopId}`
const mustCloseShift = (found: Overnight | null) => !!found && !found.skipped_by

export function useOvernight(shopId: string | null, online: boolean) {
  const [overnight, setOvernight] = useState<Overnight | null>(null)

  const keep = useCallback((found: Overnight | null) => {
    if (!shopId) return
    setOvernight(found)
    try {
      if (found) localStorage.setItem(cacheKey(shopId), JSON.stringify(found))
      else localStorage.removeItem(cacheKey(shopId))
    } catch (e) { console.warn('overnight shift: not remembered on this device', e) }
  }, [shopId])

  // answers whether a shift must still be closed; undefined when the server did not say
  const refresh = useCallback(async () => {
    if (!shopId) return
    const { data, error } = await authClient.rpc('cash_session_state', { p_shop_id: shopId })
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    // no answer: what was known stays, and the database still checks every bill
    if (error) { console.warn('overnight shift: could not ask the server', error.message); return }
    const found = (data as { overnight?: Overnight | null }).overnight ?? null
    keep(found)
    return mustCloseShift(found)
  }, [shopId, keep])

  // a POS opened without internet still knows about a shift it saw left open
  useEffect(() => {
    if (!shopId) return
    try {
      const known = localStorage.getItem(cacheKey(shopId))
      if (known) setOvernight(JSON.parse(known) as Overnight)
    } catch (e) { console.warn('overnight shift: saved copy not readable', e) }
  }, [shopId])

  useEffect(() => {
    if (!online) return
    void refresh()
    // the day changes while the POS stays open, and another device may close the shift
    const timer = setInterval(() => void refresh(), 5 * 60000)
    const onShow = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onShow)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [online, refresh])

  // the database has just accepted the manager's PIN: the payment opens without waiting for another answer
  const letPass = (by: string | null) => keep(overnight && { ...overnight, skipped_by: by ?? '-' })

  // Offline, what this device remembers may be out of date (closed on another device) and the database takes
  // offline bills anyway: the POS only says so then, and stops the sale when it can ask again
  const known = mustCloseShift(overnight)
  return { letPass, mustClose: online && known, unsure: !online && known, overnight, refresh }
}
