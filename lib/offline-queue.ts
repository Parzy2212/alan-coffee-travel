'use client'

import { PENDING_ORDERS, openOfflineDB } from './offline-db'

export type OfflineOrder = {
  id: string           // local UUID
  payload: Record<string, unknown>
  createdAt: number
  attempts: number
  lastAttempt: number | null
  rejected?: string    // the server's refusal; set = no more automatic sending
  refused?: string     // the last refusal, kept when the bill is sent again
  lastError?: string   // what the last send without a decision said; '' = no answer, so the bill may be in the system
  unsure?: boolean     // a send has no answer (it may still be on its way) and no refusal came after it
  sendId?: string      // the latest send: two tabs can overlap (one hung), and only that send's answer settles the bill
}

export const QUEUE_CHANNEL = 'alan-offline-queue'

/** After this many sends without an answer the bill is shown to the cashier (sending still goes on). */
export const STALLED_AFTER = 10

const STORE  = PENDING_ORDERS
const openDB = openOfflineDB

function tx(db: IDBDatabase, mode: IDBTransactionMode) {
  return db.transaction(STORE, mode).objectStore(STORE)
}

/** Resolves once the change is on the disk: a request that succeeded can still be undone when its transaction aborts (storage full). */
async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDB()
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite', { durability: 'strict' })
    t.oncomplete = () => {
      // an open list of these bills, here or in another tab, must not go on offering what is no longer true
      if (typeof BroadcastChannel !== 'undefined') { const c = new BroadcastChannel(QUEUE_CHANNEL); c.postMessage(null); c.close() }
      resolve()
    }
    t.onabort = () => reject(t.error ?? new Error('storage write aborted'))
    change(t.objectStore(STORE))
  })
}

export async function enqueueOrder(payload: Record<string, unknown>, id: string = crypto.randomUUID(), unsure = false): Promise<string> {
  const row: OfflineOrder = { id, payload, createdAt: Date.now(), attempts: 0, lastAttempt: null, unsure }
  // put, not add: saving the same checkout again (same id) must not fail
  await write(s => { s.put(row) })
  tryRegisterSync()
  return id
}

export async function getPendingOrders(): Promise<OfflineOrder[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const req = tx(db, 'readonly').getAll()
    req.onsuccess = () => resolve(req.result as OfflineOrder[])
    req.onerror   = () => reject(req.error)
  })
}

export async function removeOrder(id: string): Promise<void> {
  await write(s => { s.delete(id) })
}

/** Removes the bill only if it may be removed as it is on the disk now, not as a list showed it. Returns what was removed. */
export async function removeOrderIf(id: string, allowed: (o: OfflineOrder) => boolean): Promise<OfflineOrder | undefined> {
  let removed: OfflineOrder | undefined
  await write(s => {
    const req = s.get(id)
    req.onsuccess = () => {
      const o = req.result as OfflineOrder | undefined
      if (o && allowed(o)) { s.delete(id); removed = o }
    }
  })
  return removed
}

/** Returns the bill as it was before the change; nothing when it is no longer there. */
async function patchOrder(id: string, patch: (o: OfflineOrder) => OfflineOrder): Promise<OfflineOrder | undefined> {
  let before: OfflineOrder | undefined
  await write(s => {
    const req = s.get(id)
    req.onsuccess = () => {
      before = req.result as OfflineOrder | undefined
      if (before) s.put(patch(before))
    }
  })
  return before
}

/** Whether the database may have the bill. Rows of older versions have no mark: sent and never refused counts as maybe. */
export const isUnsure = (o: OfflineOrder) => o.unsure ?? (!o.rejected && (o.lastError === '' || (o.attempts > 0 && !o.refused)))

/**
 * Puts a bill back in line for sending now (the cashier pressed "send again"). attempts stays
 * at the "shown" level so the bill keeps showing on the selling screen until it really gets in.
 */
export async function retryOrder(id: string): Promise<void> {
  await patchOrder(id, row => {
    const { rejected, lastError: _dropped, ...o } = row
    return { ...o, unsure: isUnsure(row), refused: rejected ?? o.refused, attempts: Math.max(o.attempts, STALLED_AFTER), lastAttempt: null }
  })
}

export async function getPendingCount(): Promise<number> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const req = tx(db, 'readonly').count()
    req.onsuccess = () => resolve(req.result)
    req.onerror   = () => reject(req.error)
  })
}

function tryRegisterSync() {
  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    navigator.serviceWorker.ready.then(reg => {
      // @ts-expect-error — SyncManager not in all TS lib versions
      reg.sync.register('offline-orders').catch((e: unknown) => console.warn('[offline-queue] background sync not registered:', e))
    })
  }
}

export function isStuck(o: OfflineOrder): boolean {
  return !!o.rejected || o.attempts >= STALLED_AFTER
}

export type ReplayResult = 'ok' | { retry: string } | { rejected: string }

/**
 * Sends the waiting bills. { retry } = no decision on the bill (try again later, with a
 * growing pause); its text is what the server said, '' when nothing came back. { rejected } = the server answered and refused the bill: sending it
 * again cannot work, so it is kept, marked, and shown to the cashier instead.
 */
export async function replayQueue(
  submitFn: (payload: Record<string, unknown>, order: OfflineOrder) => Promise<ReplayResult>
): Promise<{ replayed: number; failed: number }> {
  const orders = await getPendingOrders()
  let replayed = 0; let failed = 0
  for (const order of orders) {
    if (order.rejected) { failed++; continue }
    const delay = Math.min(1000 * 2 ** order.attempts, 30000)
    if (order.lastAttempt && Date.now() - order.lastAttempt < delay) { failed++; continue }
    const leaves = navigator.onLine // without a network nothing is sent
    const sendId = crypto.randomUUID()
    let before: OfflineOrder | undefined = order
    // Marked on the disk before it leaves: a page that closes now, or a list in another tab, must not take "no answer yet" for "not there"
    try { before = await patchOrder(order.id, o => o.rejected ? o : { ...o, sendId, unsure: isUnsure(o) || leaves }) } catch (e) {
      console.warn('[offline-queue] could not mark the bill as being sent:', e)
    }
    // removed or refused since the list was read
    if (!before || before.rejected) continue
    let result: ReplayResult = { retry: '' }
    try { result = await submitFn(order.payload, order) } catch (e) { console.warn('[offline-queue] no answer, will retry:', e) }
    if (result === 'ok') { await removeOrder(order.id); replayed++; continue }
    failed++
    const sentAt = before, answer = result, noAnswer = leaves && 'retry' in result && result.retry === ''
    try {
      await patchOrder(order.id, o => {
        const counted = { ...o, attempts: o.attempts + 1, lastAttempt: Date.now() }
        // Overtaken by a later send, whose answer decides. Without an answer this one may still get in, also after the
        // later one was refused: the bill then goes back in line.
        if (o.sendId !== sendId) return noAnswer ? { ...counted, rejected: undefined, lastError: '', unsure: true } : counted
        if ('rejected' in answer) return { ...counted, rejected: answer.rejected, refused: answer.rejected, unsure: false }
        // an answer that decides nothing leaves the bill as sure or unsure as it was before this send
        return { ...counted, lastError: answer.retry, unsure: isUnsure(sentAt) || noAnswer }
      })
    } catch (e) {
      // the bill is still in the queue; go on with the next one
      console.warn('[offline-queue] could not update the retry count:', e)
    }
  }
  return { replayed, failed }
}
