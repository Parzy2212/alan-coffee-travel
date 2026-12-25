import type { StockWarning } from '@/components/pos/OrderSuccess'
import type { Lang } from '@/contexts/LanguageContext'

export type Category = {
  id: string
  name: string
  name_lo: string | null
  parent_id: string | null
  sort_order: number
}

export type Recipe = {
  id: string
  product_name: string
  product_name_th: string | null
  product_name_lo: string | null
  category: string | null
  category_id: string | null
  price_lak: number
  image_url: string | null
  requires_customization: boolean | null
  default_sweetness: string | null
  // active variants only, cheapest first within the same sort order (072)
  variants: MenuVariant[]
}

export type MenuVariant = { id: string; kind: 'default' | 'hot' | 'iced'; price_lak: number; sort_order: number }

export type Sweetness = 'none' | 'less' | 'normal' | 'more'

// variantId / sweetness / extraShots / unitPrice are missing on carts saved before 072
// (this device's pos_cart and held orders); refreshCartItem fills them from the menu
export type CartItem = {
  cartKey: string
  recipe: Recipe
  qty: number
  customization: string
  variantId?: string | null
  sweetness?: Sweetness
  extraShots?: number
  unitPrice?: number
}

// what else the price of a held bill depends on (134); the database checks discounts again when the bill is paid
export type HeldBill = {
  discount: { preset: DiscountKey; amount: string; reason: string } | null
  customer_id: string | null  // only the number: name, level and points are read again when the bill comes back
}

export type HeldOrder = {
  id: string
  table_number: string | null
  customer_name: string | null
  note: string | null  // HELD_PRACTICE on a bill held in practice mode
  cart_items: CartItem[]
  bill?: HeldBill | null  // missing on bills held before 134
  total_lak: number
  created_at: string
}

export type PosSettings = {
  shop_name: string
  vat_percent: number
  discount_round_step: number
  qr_payment_number: string
  shop_line: string
  shop_facebook: string
  shop_address: string
  shop_phone: string
  receipt_footer: string
}

export type SuccessData = {
  queue: number
  receipt: string
  change: number
  method: PaymentMethod
  customer: string
  table: string
  discountAmt: number
  discountReason: string
  received: number
  splitTransfer: number
  cartSnapshot: CartItem[]
  subtotal: number
  finalTotal: number
  receiptLang: Lang
  isTest: boolean
  stockWarnings: StockWarning[]
  waitsHere: boolean
}

export type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

export type QueueEntry = {
  order_id: string
  queue_number: number
  queue_status: 'waiting' | 'making' | 'ready' | null
  summary: string
  staff_note?: string | null // since migration 130
}

export type QueueAction = 'making' | 'ready' | 'collected'

export type TodayOrder = {
  id: string
  queue_number: number
  status: string
  total_lak: number
  payment_method: string | null
  customer_name: string | null
  table_number: string | null
  receipt_number: string | null
  discount_amount: number
  void_reason: string | null
  staff_note?: string | null // since migration 130
  created_at_vt: string
  items: { name: string; qty: number; note: string | null }[]
}

export type PaymentMethod = 'cash' | 'qr' | 'transfer' | 'split'

export type PaymentBank = {
  id: string
  name: string
  account_number: string
  account_name: string
  color: string
}

export type PopupLine = { customization: string; qty: number; variantId: string | null; sweetness: Sweetness; extraShots: number; unitPrice: number }

export type DiscountKey = 'employee' | 'promo' | 'regular' | 'other'
