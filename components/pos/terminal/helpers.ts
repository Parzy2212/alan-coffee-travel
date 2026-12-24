'use client'

import React, { useState, useEffect } from 'react'
import { NOT_SHOP_STAFF_TEXT, isNetworkError, isNotShopStaff } from '@/lib/supabase-auth'
import type { OfflineOrder } from '@/lib/offline-queue'
import type { Sweetness, MenuVariant, Recipe, CartItem, PaymentMethod } from '@/components/pos/terminal/types'

export const GOLD  = '#c9a84c'

export const BLACK = '#0f0f0f'

export const GREEN = '#4cba7f'

export const RED   = '#e05555'

export function fmtLak(n: number): string {
  return n.toLocaleString('en-US') + ' LAK'
}

export function fmtQueue(n: number): string {
  return '#' + String(n).padStart(3, '0')
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function fmtTimeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${mins}m ago`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

export function sweetnessFromDefault(ds: string | null): string {
  if (ds === 'less') return 'หวานน้อย'
  if (ds === 'none') return 'ไม่หวาน'
  return 'หวานปกติ'
}

// The Thai label is what the cart, queue and receipt show; the code is what the database cuts stock by
export function sweetnessCode(text: string): Sweetness {
  if (text.includes('ไม่หวาน')) return 'none'
  if (text.includes('หวานน้อย')) return 'less'
  if (text.includes('หวานมาก')) return 'more'
  return 'normal'
}

export const VARIANT_LABEL: Record<MenuVariant['kind'], string> = { default: '', hot: 'ร้อน', iced: 'เย็น' }

// Same choice checkout_order makes for a line without a variant (072): the one price,
// else the hot/iced named in the note, else the first variant
export function pickVariant(recipe: Recipe, customization: string): MenuVariant | null {
  const vs = recipe.variants ?? []
  const def = vs.find(v => v.kind === 'default')
  if (def) return def
  const kind = /(เย็น|ເຢັນ|Iced)/.test(customization) ? 'iced' : /(ร้อน|ຮ້ອນ|Hot)/.test(customization) ? 'hot' : null
  return vs.find(v => v.kind === kind) ?? vs[0] ?? null
}

export function cartKeyOf(recipeId: string, variantId: string | null | undefined, customization: string): string {
  return `${recipeId}::${variantId ?? ''}::${customization}`
}

export function lineUnitPrice(item: CartItem): number {
  return item.unitPrice ?? item.recipe.price_lak
}

// Re-prices a cart line against the menu as it is now, so the total shown is what checkout_order
// charges after a price change. Returns the same object when nothing changed.
export function refreshCartItem(item: CartItem, current: Recipe | undefined, shotPrice: number | null): CartItem {
  if (!current) {
    // menu item switched off or not loaded: left as is, checkout refuses it with a message
    return item.recipe.variants ? item : { ...item, recipe: { ...item.recipe, variants: [] } }
  }
  if (item.variantId) {
    const v = current.variants.find(x => x.id === item.variantId)
    // that hot/iced is switched off: never swap the drink silently, checkout refuses it with a message
    if (!v) return item.recipe === current ? item : { ...item, recipe: current }
    const unitPrice = v.price_lak + (item.extraShots ?? 0) * (shotPrice ?? 0)
    return item.recipe === current && item.unitPrice === unitPrice ? item : { ...item, recipe: current, unitPrice }
  }
  const v = pickVariant(current, item.customization)
  const shots = item.extraShots ?? 0
  const unitPrice = (v?.price_lak ?? current.price_lak) + shots * (shotPrice ?? 0)
  // a menu with no variants (old offline menu copy) keeps variantId null: unchanged must stay the same object
  if (!v && item.recipe === current && item.unitPrice === unitPrice) return item
  return {
    ...item, recipe: current, variantId: v?.id ?? null,
    sweetness: item.sweetness ?? sweetnessCode(item.customization), extraShots: shots,
    unitPrice, cartKey: cartKeyOf(current.id, v?.id, item.customization),
  }
}

export const NETWORK_TIMEOUT_MS = 10000

// status 0 = no reply (network down or timed out); 502-504 = gateway down. The server has not refused anything.
export const serverNotReached = (status: number) => status === 0 || status === 502 || status === 503 || status === 504

export const MENU_CACHE_KEY = 'pos-menu-v2'

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// offline bills get 901, 902 ... per day; the server keeps the number if it is still free
export function nextOfflineQueueNumber(): number {
  const key = 'pos_offline_queue_' + new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
  let n = 0
  try { n = parseInt(localStorage.getItem(key) || '0', 10) || 0 } catch { /* storage blocked */ }
  n = n >= 99 ? 1 : n + 1
  try { localStorage.setItem(key, String(n)) } catch { /* storage blocked */ }
  return 900 + n
}

// 42501: the account signed in on this device is not a shop owner / manager / cashier (076)
// queue / today's bills are readable only by a signed-in member of the shop (081)
export function queueErrText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return NOT_SHOP_STAFF_TEXT
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด'
  return error.message
}

export function heldErrText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return 'บัญชีที่เข้าสู่ระบบบนเครื่องนี้ไม่มีสิทธิ์พักบิล — เข้าสู่ระบบด้วยบัญชีของร้าน'
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด ลองใหม่'
  return error.message
}

// Bills saved before 055 were {p_cart, p_customer_id, _meta} and never synced (the old replay sent _meta to the RPC).
// The shop had not sold for real yet, so they are sent as TEST bills, dated now: accepted only inside an
// open test window (060), otherwise refused and shown as stuck for the manager to delete.
export function offlineCheckoutArgs(payload: Record<string, unknown>, order: OfflineOrder, shopId: string | null): Record<string, unknown> {
  if (payload.fn === 'checkout_order') return payload.args as Record<string, unknown>
  const cart = (payload.p_cart ?? []) as { recipe_id: string; qty: number; unit_price_lak: number; customization: string | null }[]
  const meta = (payload._meta ?? {}) as { method?: string; receivedNum?: number; discountAmt?: number; discountReason?: string; table?: string; customerName?: string; staffNote?: string }
  const subtotal = cart.reduce((s, i) => s + i.unit_price_lak * i.qty, 0)
  const discount = Math.min(meta.discountAmt ?? 0, subtotal)
  return {
    p_client_uuid: order.id, p_shop_id: shopId, p_employee_id: null,
    p_cart: cart.map(({ recipe_id, qty, customization }) => ({ recipe_id, qty, customization })),
    p_customer_id: payload.p_customer_id ?? null, p_payment_method: meta.method ?? 'cash',
    p_amount_received: meta.method === 'cash' ? Math.max(meta.receivedNum ?? 0, subtotal - discount) : null,
    p_discount_lak: discount, p_discount_reason: meta.discountReason || null,
    p_table_number: meta.table || null, p_customer_name: meta.customerName || null, p_staff_note: meta.staffNote || null,
    p_is_test: true, p_expected_total: subtotal - discount,
  }
}

export function translateError(msg: string): string {
  if (isNotShopStaff(msg)) return NOT_SHOP_STAFF_TEXT
  if (msg.includes('DISCOUNT_NEEDS_PIN')) return 'ส่วนลดเกินเพดาน ต้องใช้ PIN ผู้จัดการ'
  if (msg.includes('SHIFT_OVERNIGHT')) return 'กะของวันก่อนยังไม่ปิด ปิดกะก่อน แล้วกดยืนยันอีกครั้ง'
  if (msg.includes('TEST_MODE_OFF')) return 'โหมดทดสอบหมดเวลาหรือถูกปิดแล้ว กดคิดเงินอีกครั้ง บิลนี้จะเป็นบิลจริง'
  if (msg.includes('PRICE_CHANGED')) return 'ราคาเมนูเปลี่ยนแล้ว กด F5 โหลดหน้าใหม่ (ยอดในตะกร้าจะเป็นราคาใหม่) แล้วคิดเงินอีกครั้ง'
  if (msg.includes('menu item not available')) return 'มีเมนู (หรือแบบร้อน/เย็น) ในบิลที่ถูกปิดหรือลบไปแล้ว ลบรายการนั้นออกจากตะกร้า แล้วเพิ่มใหม่'
  if (msg.includes('cash received is less')) return 'เงินที่รับมาไม่เพียงพอ'
  if (msg.includes('discount must be')) return 'ส่วนลดมากกว่ายอดบิล'
  if (msg.includes('split payment is less')) return 'เงินสด + โอน ยังไม่ครบยอดบิล'
  if (msg.includes('transfer part is more')) return 'ยอดโอนมากกว่ายอดบิล ส่วนที่เกินต้องเป็นเงินสด'
  if (msg.includes('employee is not an active')) return 'พนักงานที่เข้ากะอยู่ไม่ได้อยู่ในร้านนี้ ออกจากกะแล้วใส่ PIN ใหม่'
  if (msg.includes('EXTRA_SHOT_NOT_SET')) return 'ร้านยังไม่ได้ตั้งราคา extra shot ลบ extra shot ออกจากบิล หรือให้เจ้าของตั้งราคาในหลังร้านก่อน'
  if (msg.includes('variant does not belong')) return 'แบบร้อน/เย็นในบิลไม่ตรงกับเมนู ลบรายการนั้นออกจากตะกร้า แล้วเพิ่มใหม่'
  if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('fetch'))
    return 'ไม่สามารถเชื่อมต่อได้ กรุณาลองใหม่'
  if (msg.includes('JWT') || msg.includes('auth'))
    return 'หมดเวลา กรุณาเข้าสู่ระบบใหม่'
  return 'เกิดข้อผิดพลาด กรุณาลองใหม่'
}

export const PAY_METHODS: { value: PaymentMethod; label: string; icon: string }[] = [
  { value: 'cash',     label: 'เงินสด',   icon: '💵' },
  { value: 'qr',       label: 'QR Code',  icon: '📱' },
  { value: 'transfer', label: 'โอนเงิน',  icon: '🏦' },
  { value: 'split',    label: 'แยกบิล',   icon: '✂️' },
]

export const popupInput: React.CSSProperties = {
  width: '100%', padding: '8px 12px', borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.1)',
  backgroundColor: 'rgba(255,255,255,0.05)',
  color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box',
}

export function useIsSmall() {
  const [small, setSmall] = useState(false)
  useEffect(() => {
    const fn = () => setSmall(window.innerWidth < 768)
    fn()
    window.addEventListener('resize', fn)
    return () => window.removeEventListener('resize', fn)
  }, [])
  return small
}

export const DISCOUNT_PRESETS = [
  { key: 'employee', label: 'บัตรพนักงาน', pct: 15 },
  { key: 'promo',    label: 'โปรโมชัน',    pct: 10 },
  { key: 'regular',  label: 'ลูกค้าประจำ', pct: 5  },
  { key: 'other',    label: 'อื่นๆ',        pct: 0  },
] as const
