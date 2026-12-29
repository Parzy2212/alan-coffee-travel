'use client'

// Bills sold offline that the server refused, or that were sent many times without an answer.
// They stay on this device until someone deals with them. Shared by both looks.

import { useCallback, useEffect, useState } from 'react'
import { getPendingOrders, isStuck, removeOrder, retryOrder, type OfflineOrder } from '@/lib/offline-queue'
import { pinErrorText } from '@/lib/employee-pin'
import { authClient, isNotShopStaff } from '@/lib/supabase-auth'
import { msg, type Msg, type PosWord } from '@/lib/pos-i18n'

export type StuckSummary = { items?: { name: string; qty: number; price: number; note?: string | null }[]; received?: number | null }
export type StuckArgs = { p_table_number?: string | null; p_customer_name?: string | null; p_discount_lak?: number; p_discount_reason?: string | null; p_staff_note?: string | null; p_expected_total?: number; p_payment_method?: string; p_queue_number?: number; p_created_at?: string; p_is_test?: boolean; p_cart?: unknown[] }

// why the server has not taken a bill, as a word both looks can show
export function reasonWord(text: string): PosWord {
  if (!text) return 'whyNotYet'
  if (text.includes('DISCOUNT_NEEDS_PIN')) return 'whyDiscount'
  if (text.includes('TEST_MODE_OFF')) return 'whyTestOff'
  if (text.includes('PRICE_CHANGED')) return 'whyPrice'
  if (text.includes('Insufficient stock')) return 'whyStock'
  if (text.includes('employee is not an active')) return 'whyStaff'
  // 'sale time out of range' = the 30-day limit before migration 071
  if (text.includes('SALE_TOO_OLD') || text.includes('sale time out of range')) return 'whyOld'
  if (text.includes('menu item not available')) return 'whyMenuGone'
  if (text.includes('cash received is less')) return 'whyCashLow'
  if (text.includes('discount must be')) return 'whyDiscBig'
  if (isNotShopStaff(text)) return 'whySignedOut'
  if (text.includes('shop not found') || text.includes('JWT') || text.includes('permission') || text.includes('Could not find the function')) return 'whyRefused'
  return 'whyOther'
}

/** What the server last said about a bill; '' = it never answered. */
export const reasonOf = (o: OfflineOrder) => o.rejected ?? o.lastError ?? o.refused ?? ''

/** Only a bill the server surely does not have. One without an answer may be in the system already: selling it again counts it twice. */
export const canSellAgain = (o: OfflineOrder) => !!(o.rejected || o.refused) || /Could not find the function|shop not found/.test(o.lastError ?? '')

/** A practice bill of an old version, never a real sale. */
export const isOldFormat = (o: OfflineOrder) => o.payload.fn !== 'checkout_order'

export const canRemove = (o: OfflineOrder) => canSellAgain(o) || isOldFormat(o)

const REMOVED_KEY = 'alan_removed_offline_bills'

// The remove button deletes the only copy of the bill, so keep a note of what was removed and by whom.
function noteRemoved(o: OfflineOrder, by: string) {
  try {
    const list = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? '[]') as unknown[]
    list.push({ removedAt: new Date().toISOString(), removedBy: by, order: o })
    localStorage.setItem(REMOVED_KEY, JSON.stringify(list.slice(-50)))
  } catch { /* storage blocked */ }
}

export function useStuckBills(shopId: string | null) {
  const [stuck, setStuck] = useState<OfflineOrder[]>([])
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [note, setNote] = useState<Msg | null>(null)
  const [busy, setBusy] = useState(false)

  const closeList = useCallback(() => { setOpen(false); setRemoving(null); setPin('') }, [])

  const refresh = useCallback(async () => {
    try { setStuck((await getPendingOrders()).filter(isStuck).sort((a, b) => a.createdAt - b.createdAt)) } catch { /* storage blocked */ }
  }, [])

  useEffect(() => {
    void refresh()
    const id = setInterval(refresh, 15000)
    window.addEventListener('alan:queue-changed', refresh)
    return () => { clearInterval(id); window.removeEventListener('alan:queue-changed', refresh) }
  }, [refresh])

  async function sendAgain(id: string) {
    setNote(msg('sending'))
    try {
      await retryOrder(id)
      await refresh()
      window.dispatchEvent(new Event('alan:replay-offline-queue'))
    } catch { setNote(msg('sendFailed')) }
  }

  async function confirmRemove(id: string) {
    if (busy) return
    const target = stuck.find(o => o.id === id)
    if (!target || !canRemove(target)) { setRemoving(null); setNote(msg('stuckWait')); return }
    if (!shopId || !/^\d{4}$/.test(pin)) { setNote(msg('testPinNeed')); return }
    setBusy(true); setNote(null)
    try {
      const { data, error } = await authClient.rpc('verify_employee_pin', { p_shop_id: shopId, p_pin: pin })
      if (error) {
        setNote({ raw: pinErrorText(error) })
        return
      }
      const manager = ((data ?? []) as { name: string; role: string }[]).find(e => e.role === 'manager' || e.role === 'owner')
      if (!manager) { setNote(msg('notMgrPin')); return }
      noteRemoved(target, manager.name)
      await removeOrder(id)
      setRemoving(null)
      await refresh()
      window.dispatchEvent(new Event('alan:queue-changed'))
    } catch {
      setNote(msg('pinNet'))
    } finally { setBusy(false); setPin('') }
  }

  function openList() { setOpen(true); setNote(null) }
  function askRemove(id: string) { setRemoving(id); setPin(''); setNote(null) }
  function keep() { setRemoving(null); setPin(''); setNote(null) }

  return { stuck, open, openList, closeList, removing, askRemove, keep, pin, setPin, note, busy, sendAgain, confirmRemove }
}
