import type { HeldOrder } from '@/components/pos/terminal/types'
import { NETWORK_TIMEOUT_MS } from '@/lib/network-status'

// Bringing a bill back deletes it on the server first. If the reply is lost, nobody knows whether it was deleted, and the
// only copy may be gone. So this device keeps the bill from before the request until there is a clear answer.
const KEY = 'pos_held_unsure'
type KeptBill = HeldOrder & { asked_at?: number }

export function unsureHeld(): KeptBill[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as KeptBill[] }
  catch (e) { console.warn('held bills: saved copies not readable', e); return [] }
}

function save(bills: KeptBill[]) {
  try {
    if (bills.length > 0) localStorage.setItem(KEY, JSON.stringify(bills))
    else localStorage.removeItem(KEY)
  } catch (e) { console.warn('held bills: copy not kept on this device', e) }
}

export const rememberHeld = (bill: HeldOrder) => save([...unsureHeld().filter(b => b.id !== bill.id), { ...bill, asked_at: Date.now() }])
// The request to take it off the list may still be on its way (the POS moved to another tab, or was reloaded): that the
// server has the bill at this moment says nothing yet.
export const mayStillLand = (bill: KeptBill) => Date.now() - (bill.asked_at ?? 0) < NETWORK_TIMEOUT_MS
export const forgetHeld = (ids: string[]) => save(unsureHeld().filter(b => !ids.includes(b.id)))
