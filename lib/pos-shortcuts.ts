// The keyboard shortcuts of the POS, listed by both looks
import type { PosWord } from '@/lib/pos-i18n'

export type ShortcutGroup = 'Solo' | 'Payment' | 'Classic'
export type Shortcut = { keys: string[]; group: ShortcutGroup; word: PosWord }

export const SHORTCUTS: Shortcut[] = [
  { keys: ['1-9'], word: 'kAdd', group: 'Solo' },
  { keys: ['Space'], word: 'kPay', group: 'Solo' },
  { keys: ['@'], word: 'pickCustomer', group: 'Solo' },
  { keys: ['0-9'], word: 'kTypeCash', group: 'Payment' },
  { keys: ['Backspace'], word: 'kEraseCash', group: 'Payment' },
  { keys: ['Space'], word: 'kExact', group: 'Payment' },
  { keys: ['Enter'], word: 'kConfirm', group: 'Payment' },
  { keys: ['Ctrl', 'P'], word: 'kPayOpen', group: 'Classic' },
  { keys: ['Ctrl', 'H'], word: 'kHold', group: 'Classic' },
  { keys: ['Ctrl', 'L'], word: 'kHeld', group: 'Classic' },
  { keys: ['/'], word: 'kSearch', group: 'Classic' },
  { keys: ['Esc'], word: 'kClose', group: 'Classic' },
  { keys: ['F1', '?'], word: 'kList', group: 'Classic' },
]
