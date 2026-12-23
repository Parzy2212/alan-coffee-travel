import type { Lang } from '@/contexts/LanguageContext'
import { t, type PosWord } from '@/lib/pos-i18n'
import type { DiscountKey, PaymentMethod } from '@/components/pos/terminal/types'

export const num = (n: number) => n.toLocaleString('en-US')
export const kip = (n: number, lang: Lang) => `${num(n)} ${t('kip', lang)}`

export const PAY_WORD: Record<PaymentMethod, PosWord> = { cash: 'cash', qr: 'qr', transfer: 'transferShort', split: 'split' }
export const DISCOUNT_WORD: Record<DiscountKey, PosWord> = { employee: 'dEmployee', promo: 'dPromo', regular: 'dRegular', other: 'dOther' }

// The cart, queue and receipt store these Thai words (the database reads the sweetness from them), so
// the stored text stays Thai and only what the cashier sees is translated.
const STORED: Record<string, PosWord> = {
  'หวานปกติ': 'sweetNormal', 'หวานน้อย': 'sweetLess', 'ไม่หวาน': 'sweetNone',
  'ร้อน': 'hot', 'เย็น': 'iced', 'ไม่ใส่น้ำแข็ง': 'noIce', 'ห่อแยก': 'packApart',
}
export const storedWord = (text: string, lang: Lang) => Object.hasOwn(STORED, text) ? t(STORED[text], lang) : text
export const noteText = (customization: string, lang: Lang) =>
  customization.split(' · ').map(part => part.split(', ').map(p => storedWord(p, lang)).join(', ')).join(' · ')
