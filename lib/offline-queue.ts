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
}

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
    t.oncomplete = () => resolve()
    t.onabort = () => reject(t.error ?? new Error('storage write aborted'))
    change(t.objectStore(STORE))
  })
}

export async function enqueueOrder(payload: Record<string, unknown>, id: string = crypto.randomUUID()): Promise<string> {
  const row: OfflineOrder = { id, payload, createdAt: Date.now(), attempts: 0, lastAttempt: null }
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

async function patchOrder(id: string, patch: (o: OfflineOrder) => OfflineOrder): Promise<void> {
  await write(s => {
    const req = s.get(id)
    req.onsuccess = () => { if (req.result) s.put(patch(req.result as OfflineOrder)) }
  })
}

/**
 * Puts a bill back in line for sending now (the cashier pressed "send again"). attempts stays
 * at the "shown" level so the bill keeps showing on the selling screen until it really gets in.
 */
export async function retryOrder(id: string): Promise<void> {
  await patchOrder(id, ({ rejected, lastError: _dropped, ...o }) => ({ ...o, refused: rejected ?? o.refused, attempts: Math.max(o.attempts, STALLED_AFTER), lastAttempt: null }))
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
    let result: ReplayResult = { retry: '' }
    try { result = await submitFn(order.payload, order) } catch (e) { console.warn('[offline-queue] no answer, will retry:', e) }
    if (result === 'ok') { await removeOrder(order.id); replayed++; continue }
    failed++
    const outcome = 'rejected' in result ? { rejected: result.rejected, refused: result.rejected } : { lastError: result.retry }
    try {
      await patchOrder(order.id, o => ({ ...o, attempts: o.attempts + 1, lastAttempt: Date.now(), ...outcome }))
    } catch (e) {
      // the bill is still in the queue; go on with the next one
      console.warn('[offline-queue] could not update the retry count:', e)
    }
  }
  return { replayed, failed }
}
