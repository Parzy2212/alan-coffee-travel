'use client'

import { useCallback, useEffect, useState } from 'react'
import { authClient } from '@/lib/supabase-auth'

// The drawer shift left open since an earlier day. The database refuses the sale then (089); this lets the POS
// say so before the customer pays. null = nothing to close, also on a database without 089.
export type Overnight = { session_id: string; opened_at: string; opened_by: string | null; skipped_by: string | null }

const cacheKey = (shopId: string) => `pos_overnight_${shopId}`

export function useOvernight(shopId: string | null, online: boolean) {
  const [overnight, setOvernight] = useState<Overnight | null>(null)

  const keep = useCallback((found: Overnight | null) => {
    if (!shopId) return
    setOvernight(found)
    if (found) localStorage.setItem(cacheKey(shopId), JSON.stringify(found))
    else localStorage.removeItem(cacheKey(shopId))
  }, [shopId])

  const refresh = useCallback(async () => {
    if (!shopId) return
    const { data, error } = await authClient.rpc('cash_session_state', { p_shop_id: shopId })
    // no answer: what was known stays, and the database still checks every bill
    if (error) return
    keep((data as { overnight?: Overnight | null }).overnight ?? null)
  }, [shopId, keep])

  // a POS opened without internet still knows about a shift it saw left open
  useEffect(() => {
    const known = shopId && localStorage.getItem(cacheKey(shopId))
    if (known) setOvernight(JSON.parse(known) as Overnight)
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

  return { letPass, mustClose: !!overnight && !overnight.skipped_by, overnight, refresh }
}
