import type { HeldOrder } from '@/components/pos/terminal/types'

// Bringing a bill back deletes it on the server first. If the reply is lost, nobody knows whether it was deleted, and the
// only copy may be gone. So this device keeps the bill from before the request until there is a clear answer.
const KEY = 'pos_held_unsure'

export function unsureHeld(): HeldOrder[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as HeldOrder[] }
  catch (e) { console.warn('held bills: saved copies not readable', e); return [] }
}

function save(bills: HeldOrder[]) {
  try {
    if (bills.length > 0) localStorage.setItem(KEY, JSON.stringify(bills))
    else localStorage.removeItem(KEY)
  } catch (e) { console.warn('held bills: copy not kept on this device', e) }
}

export const rememberHeld = (bill: HeldOrder) => save([...unsureHeld().filter(b => b.id !== bill.id), bill])
export const forgetHeld = (ids: string[]) => save(unsureHeld().filter(b => !ids.includes(b.id)))

// The list as the server last gave it, so the bills can still be read after a reload without internet.
const LIST_KEY = 'pos_held_list'

export function heldListCopy(): HeldOrder[] {
  try { return JSON.parse(localStorage.getItem(LIST_KEY) ?? '[]') as HeldOrder[] }
  catch (e) { console.warn('held bills: saved list not readable', e); return [] }
}

export function keepHeldList(bills: HeldOrder[]) {
  try { localStorage.setItem(LIST_KEY, JSON.stringify(bills)) }
  catch (e) { console.warn('held bills: list not kept on this device', e) }
}

// Off the server for certain. Not left to the next refresh: without internet the bill would still be read as held and sold twice.
export function heldIsGone(id: string) {
  forgetHeld([id])
  keepHeldList(heldListCopy().filter(b => b.id !== id))
}
