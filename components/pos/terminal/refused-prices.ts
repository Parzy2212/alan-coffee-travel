// Items of a bill the server refused for its prices. They cannot be paid for until this device has read both the menu
// and the extra shot price again: either one can be the price that was wrong.
export type RefusedPrices = { items: string[]; menu: boolean; shot: boolean }

export function stillRefused(r: RefusedPrices | null, read: Partial<Pick<RefusedPrices, 'menu' | 'shot'>>): RefusedPrices | null {
  const next = r && { ...r, ...read }
  return next && (next.menu || next.shot) ? next : null
}
