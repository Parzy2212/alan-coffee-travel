// The keyboard shortcuts of the POS, listed by both looks
import type { PosWord } from '@/lib/pos-i18n'

export type ShortcutGroup = 'Solo' | 'Payment' | 'Classic'
// amount: a quick-pay button, shown as written
export type Shortcut = { keys: string[]; group: ShortcutGroup } & ({ word: PosWord } | { amount: string })

export const SHORTCUTS: Shortcut[] = [
  { keys: ['1-9'], word: 'kAdd', group: 'Solo' },
  { keys: ['Space'], word: 'kPay', group: 'Solo' },
  { keys: ['@'], word: 'pickCustomer', group: 'Solo' },
  { keys: ['1'], word: 'kExact', group: 'Payment' },
  { keys: ['2'], amount: '20,000 ₭', group: 'Payment' },
  { keys: ['3'], amount: '50,000 ₭', group: 'Payment' },
  { keys: ['4'], amount: '100,000 ₭', group: 'Payment' },
  { keys: ['5'], amount: '200,000 ₭', group: 'Payment' },
  { keys: ['Enter'], word: 'kConfirm', group: 'Payment' },
  { keys: ['Ctrl', 'P'], word: 'kPayOpen', group: 'Classic' },
  { keys: ['Ctrl', 'H'], word: 'kHold', group: 'Classic' },
  { keys: ['Ctrl', 'L'], word: 'kHeld', group: 'Classic' },
  { keys: ['/'], word: 'kSearch', group: 'Classic' },
  { keys: ['Esc'], word: 'kClose', group: 'Classic' },
  { keys: ['F1', '?'], word: 'kList', group: 'Classic' },
]
