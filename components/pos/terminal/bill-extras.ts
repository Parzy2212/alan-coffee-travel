import type { PosCustomer } from '@/lib/customers'
import type { CartItem, HeldBill } from '@/components/pos/terminal/types'

// What belongs to the bill on the till besides its items. The whole member is kept, not only the number: without
// internet it could not be looked up again, and the bill would come back at another price.
export type BillExtras = { discount: HeldBill['discount']; member: PosCustomer | null; table: string; guestName: string }
export const NO_EXTRAS: BillExtras = { discount: null, member: null, table: '', guestName: '' }

const KEY = 'pos_bill_extras'

export function readExtras(): BillExtras {
  try { return { ...NO_EXTRAS, ...JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<BillExtras> | null } }
  catch (e) { console.warn('bill: discount, member and table kept on this device are not readable', e); return NO_EXTRAS }
}

// Throws when the device cannot keep it. The items go last: extras without items are never read, items without them
// would be sold at another price.
export function saveBill(cart: CartItem[], extras: BillExtras) {
  localStorage.setItem(KEY, JSON.stringify(extras))
  localStorage.setItem('pos_cart', JSON.stringify(cart))
}
