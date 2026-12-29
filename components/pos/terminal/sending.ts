import { enqueueOrder } from '@/lib/offline-queue'
import { nextOfflineQueueNumber } from '@/components/pos/terminal/helpers'

// The bill whose payment was pressed and that has no answer yet. Nobody knows whether the database has it, so a POS that
// starts again (reload, another tab) must send this same bill, with its number, and not let it be sold as a new one.
const KEY = 'pos_sending'
export type SendingBill = { id: string; payload: { fn: string; args: Record<string, unknown>; summary: unknown } }

export function rememberSending(bill: SendingBill) {
  try { localStorage.setItem(KEY, JSON.stringify(bill)) }
  catch (e) { console.warn('payment: not kept on this device while it is being sent', e) }
}

export function forgetSending() {
  try { localStorage.removeItem(KEY) }
  catch (e) { console.warn('payment: the kept copy could not be removed', e) }
}

function readSending(): SendingBill | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as SendingBill | null }
  catch (e) { console.warn('payment: the kept copy is not readable', e); return null }
}

// Before the POS loads its bill. The money was taken, as with a payment that times out, so it waits with the offline
// bills; the database answers "already have it" when the first one did arrive.
export async function recoverSending(): Promise<'none' | 'kept' | 'failed'> {
  const bill = readSending()
  if (!bill) return 'none'
  try {
    await enqueueOrder({ ...bill.payload, args: { ...bill.payload.args, p_queue_number: nextOfflineQueueNumber() } }, bill.id, true)
    localStorage.removeItem('pos_cart')
  } catch (e) {
    console.error('payment: the bill without an answer could not be put with the waiting bills', e)
    return 'failed'
  }
  forgetSending()
  return 'kept'
}
