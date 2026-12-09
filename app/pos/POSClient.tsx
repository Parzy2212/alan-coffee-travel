'use client'

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '@/lib/supabase'
import { authClient, isNetworkError, isNotShopStaff, NOT_SHOP_STAFF_TEXT } from '@/lib/supabase-auth'
import { MoneyInput } from '@/components/MoneyInput'
import { PinPad } from '@/components/pos/PinPad'
import { CashDrawer } from '@/components/pos/CashDrawer'
import { ActiveEmployeeBadge } from '@/components/pos/ActiveEmployeeBadge'
import { OrderSuccess, type PrintStatus, type StockWarning } from '@/components/pos/OrderSuccess'
import { KeyboardShortcuts } from '@/components/pos/KeyboardShortcuts'
import { CustomerSelector } from '@/components/pos/CustomerSelector'
import { SelectedCustomerChip } from '@/components/pos/SelectedCustomerChip'
import { SyncStatus } from '@/components/SyncStatus'
import { TestModeBanner, TestModePinDialog } from '@/components/pos/TestModeBanner'
import { getLoyaltySettings, type PosCustomer, type LoyaltySettings } from '@/lib/customers'
import { pinWaitText } from '@/lib/employee-pin'
import { computeVipDiscount, getVipDiscountPct, TIER_META } from '@/lib/loyalty'
import { roundedDiscount, parseDiscountRoundStep, discountCap, DEFAULT_DISCOUNT_ROUND_STEP } from '@/lib/discount-rounding'
import { enqueueOrder, replayQueue, type OfflineOrder } from '@/lib/offline-queue'
import { StuckBillsBanner } from '@/components/pos/StuckBillsBanner'
import { useNetworkStatus } from '@/lib/network-status'
import { useTestMode } from '@/lib/test-mode'
import { getPinnedRecipes, togglePinnedRecipe } from '@/lib/user-preferences'
import { useActiveEmployee } from '@/lib/use-active-employee'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { LanguageSwitcher } from '@/components/pos/LanguageSwitcher'
import { AppNav } from '@/components/AppNav'
import { getMenuName } from '@/lib/menu-i18n'
import { formatSecondary } from '@/lib/currency'
import {
  printReceipt as thermalPrint, testPrint as thermalTestPrint,
  setPrinterName as saveServerPrinterName, getPrinterName as getSavedPrinterName, getPrinterIp, setPrinterIp,
  getReceiptDesign,
  effectivePrintLang, hasDismissedFallbackWarning, dismissFallbackWarning,
  saveForReprint, getSavedReceipt,
} from '@/lib/thermal-printer'
import { buildReceiptHtml, type ReceiptLang } from '@/lib/receipt-print'
import { applyShopSettingsToDevice } from '@/lib/shop-device-settings'
import {
  BG_BASE, BG_SURFACE, BG_CARD_ALT,
  BORDER_SUBTLE, BORDER_DEFAULT, BORDER_GOLD,
  TEXT_1, TEXT_2, TEXT_4,
  FONT_MONO, RADIUS, SHADOW_MODAL,
  STATE_SELECTED_BG, STATE_SELECTED_BORDER,
} from '@/lib/pos-theme-tokens'

// ─── Types ────────────────────────────────────────────────────────────────────

type Category = {
  id: string
  name: string
  name_lo: string | null
  parent_id: string | null
  sort_order: number
}

type Recipe = {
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

type MenuVariant = { id: string; kind: 'default' | 'hot' | 'iced'; price_lak: number; sort_order: number }

type Sweetness = 'none' | 'less' | 'normal' | 'more'

// variantId / sweetness / extraShots / unitPrice are missing on carts saved before 072
// (this device's pos_cart and held orders); refreshCartItem fills them from the menu
type CartItem = {
  cartKey: string
  recipe: Recipe
  qty: number
  customization: string
  variantId?: string | null
  sweetness?: Sweetness
  extraShots?: number
  unitPrice?: number
}

type HeldOrder = {
  id: string
  table_number: string | null
  customer_name: string | null
  note: string | null
  cart_items: CartItem[]
  total_lak: number
  created_at: string
  expires_at: string
}

type PosSettings = {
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

type SuccessData = {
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
}

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

type QueueEntry = {
  order_id: string
  queue_number: number
  queue_status: 'waiting' | 'making' | 'ready' | null
  summary: string
}

type QueueAction = 'making' | 'ready' | 'collected'

type TodayOrder = {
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
  created_at_vt: string
  items: { name: string; qty: number; note: string | null }[]
}

type PaymentMethod = 'cash' | 'qr' | 'transfer' | 'split'

type PaymentBank = {
  id: string
  name: string
  account_number: string
  account_name: string
  color: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const GOLD  = '#c9a84c'
const BLACK = '#0f0f0f'
const GREEN = '#4cba7f'
const RED   = '#e05555'

function fmtLak(n: number): string {
  return n.toLocaleString('en-US') + ' LAK'
}

function fmtQueue(n: number): string {
  return '#' + String(n).padStart(3, '0')
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function fmtTimeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${mins}m ago`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

function sweetnessFromDefault(ds: string | null): string {
  if (ds === 'less') return 'หวานน้อย'
  if (ds === 'none') return 'ไม่หวาน'
  return 'หวานปกติ'
}

// The Thai label is what the cart, queue and receipt show; the code is what the database cuts stock by
function sweetnessCode(text: string): Sweetness {
  if (text.includes('ไม่หวาน')) return 'none'
  if (text.includes('หวานน้อย')) return 'less'
  if (text.includes('หวานมาก')) return 'more'
  return 'normal'
}

const VARIANT_LABEL: Record<MenuVariant['kind'], string> = { default: '', hot: 'ร้อน', iced: 'เย็น' }

// Same choice checkout_order makes for a line without a variant (072): the one price,
// else the hot/iced named in the note, else the first variant
function pickVariant(recipe: Recipe, customization: string): MenuVariant | null {
  const vs = recipe.variants ?? []
  const def = vs.find(v => v.kind === 'default')
  if (def) return def
  const kind = /(เย็น|ເຢັນ|Iced)/.test(customization) ? 'iced' : /(ร้อน|ຮ້ອນ|Hot)/.test(customization) ? 'hot' : null
  return vs.find(v => v.kind === kind) ?? vs[0] ?? null
}

function cartKeyOf(recipeId: string, variantId: string | null | undefined, customization: string): string {
  return `${recipeId}::${variantId ?? ''}::${customization}`
}

function lineUnitPrice(item: CartItem): number {
  return item.unitPrice ?? item.recipe.price_lak
}

// Re-prices a cart line against the menu as it is now, so the total shown is what checkout_order
// charges after a price change. Returns the same object when nothing changed.
function refreshCartItem(item: CartItem, current: Recipe | undefined, shotPrice: number | null): CartItem {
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


const NETWORK_TIMEOUT_MS = 10000
const MENU_CACHE_KEY = 'pos-menu-v2'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// offline bills get 901, 902 ... per day; the server keeps the number if it is still free
function nextOfflineQueueNumber(): number {
  const key = 'pos_offline_queue_' + new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
  let n = 0
  try { n = parseInt(localStorage.getItem(key) || '0', 10) || 0 } catch { /* storage blocked */ }
  n = n >= 99 ? 1 : n + 1
  try { localStorage.setItem(key, String(n)) } catch { /* storage blocked */ }
  return 900 + n
}

// 42501: the account signed in on this device is not a shop owner / manager / cashier (076)
// queue / today's bills are readable only by a signed-in member of the shop (081)
function queueErrText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return NOT_SHOP_STAFF_TEXT
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด'
  return error.message
}

function heldErrText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return 'บัญชีที่เข้าสู่ระบบบนเครื่องนี้ไม่มีสิทธิ์พักบิล — เข้าสู่ระบบด้วยบัญชีของร้าน'
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด ลองใหม่'
  return error.message
}

// Bills saved before 055 were {p_cart, p_customer_id, _meta} and never synced (the old replay sent _meta to the RPC).
// The shop had not sold for real yet, so they are sent as TEST bills, dated now: accepted only inside an
// open test window (060), otherwise refused and shown as stuck for the manager to delete.
function offlineCheckoutArgs(payload: Record<string, unknown>, order: OfflineOrder, shopId: string | null): Record<string, unknown> {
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

function translateError(msg: string): string {
  if (isNotShopStaff(msg)) return NOT_SHOP_STAFF_TEXT
  if (msg.includes('DISCOUNT_NEEDS_PIN')) return 'ส่วนลดเกินเพดาน ต้องใช้ PIN ผู้จัดการ'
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

const PAY_METHODS: { value: PaymentMethod; label: string; icon: string }[] = [
  { value: 'cash',     label: 'เงินสด',   icon: '💵' },
  { value: 'qr',       label: 'QR Code',  icon: '📱' },
  { value: 'transfer', label: 'โอนเงิน',  icon: '🏦' },
  { value: 'split',    label: 'แยกบิล',   icon: '✂️' },
]

const popupInput: React.CSSProperties = {
  width: '100%', padding: '8px 12px', borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.1)',
  backgroundColor: 'rgba(255,255,255,0.05)',
  color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box',
}

function useIsSmall() {
  const [small, setSmall] = useState(false)
  useEffect(() => {
    const fn = () => setSmall(window.innerWidth < 768)
    fn()
    window.addEventListener('resize', fn)
    return () => window.removeEventListener('resize', fn)
  }, [])
  return small
}

const QUICK_AMTS = [20000, 50000, 100000, 200000]

const DISCOUNT_PRESETS = [
  { key: 'employee', label: 'บัตรพนักงาน', pct: 15 },
  { key: 'promo',    label: 'โปรโมชัน',    pct: 10 },
  { key: 'regular',  label: 'ลูกค้าประจำ', pct: 5  },
  { key: 'other',    label: 'อื่นๆ',        pct: 0  },
] as const
type DiscountKey = 'employee' | 'promo' | 'regular' | 'other'
const NUMPAD_KEYS = ['7','8','9','4','5','6','1','2','3','00','0','⌫'] as const

// ─── CartItemCard ─────────────────────────────────────────────────────────────

const CART_BOUNCE_CSS = `
@keyframes cart-icon-bounce {
  0%, 100% { transform: translateY(0); }
  45% { transform: translateY(-14px); }
  65% { transform: translateY(-8px); }
}
@media (prefers-reduced-motion: reduce) {
  .cart-icon-bounce { animation: none !important; }
}
`

function EmptyCartState() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100%', gap: 16,
      userSelect: 'none',
    }}>
      <style>{CART_BOUNCE_CSS}</style>
      <div className="cart-icon-bounce" style={{
        fontSize: 60,
        animation: 'cart-icon-bounce 2.4s cubic-bezier(0.4,0,0.2,1) infinite',
        lineHeight: 1,
      }}>🛒</div>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: 'rgba(255,255,255,0.35)', marginBottom: 6 }}>
          ยังไม่มีรายการในตะกร้า
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.18)' }}>
          เลือกเมนูจากด้านซ้ายเพื่อเริ่ม
        </div>
      </div>
    </div>
  )
}

function CartItemCard({
  item, onDecrement, onIncrement, onEdit, onDelete,
}: {
  item: CartItem
  onDecrement: () => void
  onIncrement: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div style={{
      backgroundColor: 'rgba(255,255,255,0.04)',
      borderRadius: 14,
      border: '1px solid rgba(255,255,255,0.07)',
      overflow: 'hidden',
      transition: 'border-color 0.15s',
    }}>
      {/* ── Top row: image + name + customization ── */}
      <div style={{ display: 'flex', gap: 12, padding: '14px 14px 0' }}>
        {/* Image circle */}
        {item.recipe.image_url ? (
          <img
            src={item.recipe.image_url}
            alt=""
            style={{
              width: 40, height: 40, borderRadius: '50%',
              objectFit: 'cover', flexShrink: 0,
              border: '1.5px solid rgba(201,168,76,0.2)',
            }}
          />
        ) : (
          <div style={{
            width: 40, height: 40, borderRadius: '50%', flexShrink: 0,
            backgroundColor: 'rgba(201,168,76,0.1)',
            border: '1px solid rgba(201,168,76,0.18)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 20,
          }}>☕</div>
        )}
        {/* Text */}
        <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
          <div style={{
            display: 'flex', justifyContent: 'space-between',
            alignItems: 'flex-start', gap: 6,
          }}>
            <div style={{
              fontSize: 15, fontWeight: 600, color: '#fff',
              lineHeight: 1.3, overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
            }}>
              {item.recipe.product_name}
            </div>
            <div style={{
              fontSize: 12, color: 'rgba(255,255,255,0.35)',
              flexShrink: 0, fontWeight: 600, marginTop: 1,
            }}>× {item.qty}</div>
          </div>
          {item.customization && (
            <div style={{
              fontSize: 12, color: 'rgba(255,255,255,0.38)',
              marginTop: 4, lineHeight: 1.4,
              overflow: 'hidden', textOverflow: 'ellipsis',
              display: '-webkit-box', WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical' as const,
            }}>
              {item.customization}
            </div>
          )}
        </div>
      </div>

      {/* ── Divider ── */}
      <div style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', margin: '0 14px' }} />

      {/* ── Bottom row: qty controls + price + actions ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '10px 12px',
      }}>
        {/* − qty + */}
        <button
          onClick={onDecrement}
          aria-label="ลดจำนวน"
          style={{
            width: 34, height: 34, borderRadius: 8, flexShrink: 0,
            border: '1px solid rgba(255,255,255,0.1)',
            backgroundColor: 'rgba(255,255,255,0.04)',
            color: item.qty <= 1 ? 'rgba(255,255,255,0.2)' : '#fff',
            fontSize: 20, fontWeight: 300, cursor: item.qty <= 1 ? 'default' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
        >−</button>
        <span style={{
          width: 30, textAlign: 'center', fontSize: 15,
          fontWeight: 700, color: '#fff', fontVariantNumeric: 'tabular-nums',
          flexShrink: 0,
        }}>{item.qty}</span>
        <button
          onClick={onIncrement}
          aria-label="เพิ่มจำนวน"
          style={{
            width: 34, height: 34, borderRadius: 8, flexShrink: 0,
            border: `1px solid rgba(201,168,76,0.35)`,
            backgroundColor: 'rgba(201,168,76,0.08)',
            color: GOLD, fontSize: 20, fontWeight: 300, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
        >+</button>

        {/* Total */}
        <div style={{
          flex: 1, textAlign: 'right',
          fontSize: 14, fontWeight: 700, color: GOLD,
          fontVariantNumeric: 'tabular-nums', paddingRight: 4,
        }}>
          {(lineUnitPrice(item) * item.qty).toLocaleString('en-US')} ₭
        </div>

        {/* Edit */}
        <button
          onClick={onEdit}
          aria-label="แก้ไข"
          style={{
            width: 44, height: 44, borderRadius: 10, flexShrink: 0,
            border: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: 'rgba(255,255,255,0.03)',
            color: 'rgba(255,255,255,0.45)', fontSize: 14, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = '#fff' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'rgba(255,255,255,0.45)' }}
        >✏️</button>

        {/* Delete */}
        <button
          onClick={onDelete}
          aria-label="ลบ"
          style={{
            width: 44, height: 44, borderRadius: 10, flexShrink: 0,
            border: '1px solid rgba(220,80,80,0.2)',
            backgroundColor: 'rgba(220,80,80,0.05)',
            color: '#e07070', fontSize: 16, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.12)' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.05)' }}
        >🗑️</button>
      </div>
    </div>
  )
}

// ─── CustomPopup ─────────────────────────────────────────────────────────────

const SWEETNESS_OPTIONS = [
  { value: 'หวานปกติ', icon: '🍯' },
  { value: 'หวานน้อย', icon: '💧' },
  { value: 'ไม่หวาน',  icon: '🚫' },
]
const TEMP_OPTIONS = [
  { value: 'ร้อน', icon: '🔥' },
  { value: 'เย็น', icon: '❄️' },
]
// extra shot is a priced option now (072), not a free note
const NOTE_CHIPS = ['ไม่ใส่น้ำแข็ง', 'ห่อแยก']

type PopupLine = { customization: string; qty: number; variantId: string | null; sweetness: Sweetness; extraShots: number; unitPrice: number }

const POPUP_ANIM = `
@keyframes cpopup-overlay { from{opacity:0} to{opacity:1} }
@keyframes cpopup-sheet   { from{opacity:0;transform:translateY(24px)} to{opacity:1;transform:none} }
@media (prefers-reduced-motion:reduce) {
  .cpopup-sheet,.cpopup-overlay{animation:none!important}
}
div:hover > .menu-pin-btn { opacity: 1 !important; }
`

const SHOT_RE = /^extra shot( x\d+)?$/

function CustomPopup({ recipe, shotPrice, onConfirm, onClose, initialCustomization, initialQty, initialVariantId, initialShots }: {
  recipe: Recipe
  shotPrice: number | null
  onConfirm: (line: PopupLine) => void
  onClose: () => void
  initialCustomization?: string
  initialQty?: number
  initialVariantId?: string | null
  initialShots?: number
}) {
  // Old carts may still say อุ่น (option removed 2026-11-11; the shop serves hot or iced only)
  const initParts    = (initialCustomization?.split(' · ') ?? []).map(p => p === 'อุ่น' ? 'ร้อน' : p)
  const defaultSweet = sweetnessFromDefault(recipe.default_sweetness)
  // hot/iced with their own prices once the owner sets them; until then hot/iced is only a note
  const tempVariants = recipe.variants.filter(v => v.kind !== 'default')
  const isKnownPart  = (p: string) => SWEETNESS_OPTIONS.some(s => s.value === p) || TEMP_OPTIONS.some(t => t.value === p) || SHOT_RE.test(p)

  const [sweetness, setSweetness] = useState(() => SWEETNESS_OPTIONS.find(s => initParts.includes(s.value))?.value ?? defaultSweet)
  const [temp,      setTemp]      = useState(() => TEMP_OPTIONS.find(t => initParts.includes(t.value))?.value ?? 'ร้อน')
  const [variantId, setVariantId] = useState<string | null>(() =>
    (initialVariantId && recipe.variants.some(v => v.id === initialVariantId) ? initialVariantId : null)
    ?? pickVariant(recipe, initialCustomization ?? '')?.id ?? null)
  const [shots,     setShots]     = useState(() => (shotPrice ? initialShots ?? 0 : 0))
  const [note,      setNote]      = useState(() => initParts.filter(p => !isKnownPart(p)).join(' · '))
  const [qty,       setQty]       = useState(initialQty ?? 1)
  const [noteOpen,  setNoteOpen]  = useState(() => initParts.some(p => !isKnownPart(p) && p.length > 0))
  const overlayRef                = useRef<HTMLDivElement>(null)

  const variant   = recipe.variants.find(v => v.id === variantId) ?? null
  const unitPrice = (variant?.price_lak ?? recipe.price_lak) + shots * (shotPrice ?? 0)

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === overlayRef.current) onClose()
  }

  function handleConfirm() {
    const parts = [sweetness, tempVariants.length > 0 ? (variant ? VARIANT_LABEL[variant.kind] : '') : temp]
    if (shots > 0) parts.push(shots === 1 ? 'extra shot' : `extra shot x${shots}`)
    if (note.trim()) parts.push(note.trim())
    onConfirm({
      customization: parts.filter(Boolean).join(' · '), qty, variantId: variant?.id ?? null,
      sweetness: sweetnessCode(sweetness), extraShots: shots, unitPrice,
    })
  }

  const total = unitPrice * qty

  const optCard = (selected: boolean): React.CSSProperties => ({
    padding: '16px 12px', borderRadius: 12, cursor: 'pointer', border: 'none',
    boxSizing: 'border-box',
    outline: selected ? `2px solid ${GOLD}` : '1px solid rgba(255,255,255,0.08)',
    outlineOffset: selected ? '0px' : '0px',
    backgroundColor: selected ? `rgba(201,168,76,0.12)` : 'rgba(255,255,255,0.04)',
    boxShadow: selected ? `0 0 0 4px rgba(201,168,76,0.1)` : 'none',
    color: selected ? GOLD : 'rgba(255,255,255,0.85)',
    transition: 'all 0.18s cubic-bezier(0.2,0,0,1)',
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
    minHeight: 80,
  })

  return (
    <div ref={overlayRef} onClick={handleOverlayClick} className="cpopup-overlay" style={{
      position: 'fixed', inset: 0, zIndex: 200,
      backgroundColor: 'rgba(0,0,0,0.72)',
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      animation: 'cpopup-overlay 0.2s ease',
    }}>
      <style>{POPUP_ANIM}</style>
      <div className="cpopup-sheet" style={{
        backgroundColor: '#161616',
        borderRadius: '20px 20px 0 0',
        width: '100%', maxWidth: 480, maxHeight: '85dvh',
        display: 'flex', flexDirection: 'column',
        animation: 'cpopup-sheet 0.22s cubic-bezier(0.2,0,0,1)',
        overflow: 'hidden',
      }}>

        {/* ── Header ── */}
        <div style={{
          padding: '20px 24px 16px', flexShrink: 0,
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          display: 'flex', alignItems: 'center', gap: 14,
        }}>
          {recipe.image_url ? (
            <img src={recipe.image_url} alt="" style={{
              width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', flexShrink: 0,
              border: '2px solid rgba(201,168,76,0.25)',
            }} />
          ) : (
            <div style={{
              width: 56, height: 56, borderRadius: '50%', flexShrink: 0,
              backgroundColor: 'rgba(201,168,76,0.1)',
              border: '1px solid rgba(201,168,76,0.2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 26,
            }}>☕</div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 20, fontWeight: 600, color: '#fff', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {recipe.product_name}
            </div>
            {recipe.product_name_lo && (
              <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {recipe.product_name_lo}
              </div>
            )}
            <div style={{ fontSize: 15, color: GOLD, fontWeight: 700, marginTop: 5 }}>
              {(variant?.price_lak ?? recipe.price_lak).toLocaleString()} ₭
            </div>
          </div>
          <button onClick={onClose} style={{
            width: 44, height: 44, borderRadius: '50%', border: 'none', flexShrink: 0,
            backgroundColor: 'rgba(255,255,255,0.06)',
            color: 'rgba(255,255,255,0.5)', fontSize: 22, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'background-color 0.15s',
          }}
            onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.1)')}
            onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
          >×</button>
        </div>

        {/* ── Scrollable body ── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 28 }}>

          {/* Quantity */}
          <section>
            <div style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: 14 }}>จำนวน</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, justifyContent: 'center' }}>
              <button
                onClick={() => setQty(q => Math.max(1, q - 1))}
                style={{
                  width: 60, height: 60, borderRadius: 14, border: 'none',
                  outline: '1.5px solid rgba(255,255,255,0.12)',
                  backgroundColor: qty <= 1 ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.06)',
                  color: qty <= 1 ? 'rgba(255,255,255,0.2)' : '#fff',
                  fontSize: 30, fontWeight: 300, cursor: qty <= 1 ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.15s',
                }}
              >−</button>
              <div style={{ width: 64, textAlign: 'center', fontSize: 36, fontWeight: 700, color: '#fff', lineHeight: 1 }}>{qty}</div>
              <button
                onClick={() => setQty(q => Math.min(99, q + 1))}
                style={{
                  width: 60, height: 60, borderRadius: 14, border: 'none',
                  outline: `1.5px solid ${GOLD}`,
                  backgroundColor: `rgba(201,168,76,0.12)`,
                  color: GOLD, fontSize: 30, fontWeight: 300, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.15s',
                }}
              >+</button>
            </div>
          </section>

          {/* Sweetness */}
          <section>
            <div style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: 14 }}>ความหวาน</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
              {SWEETNESS_OPTIONS.map(opt => {
                const sel = sweetness === opt.value
                const isDefault = opt.value === defaultSweet
                return (
                  <button key={opt.value} onClick={() => setSweetness(opt.value)} style={optCard(sel)}
                    onMouseEnter={e => { if (!sel) { e.currentTarget.style.outlineColor = `rgba(201,168,76,0.4)`; e.currentTarget.style.backgroundColor = `rgba(201,168,76,0.04)` }}}
                    onMouseLeave={e => { if (!sel) { e.currentTarget.style.outlineColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)' }}}
                  >
                    <span style={{ fontSize: 24, lineHeight: 1 }}>{opt.icon}</span>
                    <span style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.2, textAlign: 'center' }}>{opt.value}</span>
                    {isDefault && <span style={{ fontSize: 10, color: sel ? `rgba(201,168,76,0.6)` : 'rgba(255,255,255,0.3)', lineHeight: 1 }}>ค่าเริ่มต้น</span>}
                  </button>
                )
              })}
            </div>
          </section>

          {/* Temperature */}
          <section>
            <div style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: 14 }}>อุณหภูมิ</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8 }}>
              {tempVariants.length > 0 ? tempVariants.map(v => {
                const sel = variantId === v.id
                return (
                  <button key={v.id} onClick={() => setVariantId(v.id)} style={optCard(sel)}>
                    <span style={{ fontSize: 24, lineHeight: 1 }}>{v.kind === 'iced' ? '❄️' : '🔥'}</span>
                    <span style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.2 }}>{VARIANT_LABEL[v.kind]}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{v.price_lak.toLocaleString()} ₭</span>
                  </button>
                )
              }) : TEMP_OPTIONS.map(opt => {
                const sel = temp === opt.value
                return (
                  <button key={opt.value} onClick={() => setTemp(opt.value)} style={optCard(sel)}
                    onMouseEnter={e => { if (!sel) { e.currentTarget.style.outlineColor = `rgba(201,168,76,0.4)`; e.currentTarget.style.backgroundColor = `rgba(201,168,76,0.04)` }}}
                    onMouseLeave={e => { if (!sel) { e.currentTarget.style.outlineColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)' }}}
                  >
                    <span style={{ fontSize: 24, lineHeight: 1 }}>{opt.icon}</span>
                    <span style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.2 }}>{opt.value}</span>
                  </button>
                )
              })}
            </div>
          </section>

          {/* Extra shot: only when the owner has set its price (072) */}
          {shotPrice != null && (
            <section>
              <div style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: 14 }}>
                extra shot <span style={{ textTransform: 'none', letterSpacing: 0 }}>+{shotPrice.toLocaleString()} ₭ / shot</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, justifyContent: 'center' }}>
                <button onClick={() => setShots(n => Math.max(0, n - 1))} disabled={shots === 0} aria-label="ลด extra shot" style={{
                  width: 52, height: 52, borderRadius: 12, border: 'none', outline: '1.5px solid rgba(255,255,255,0.12)',
                  backgroundColor: 'rgba(255,255,255,0.04)', color: shots === 0 ? 'rgba(255,255,255,0.2)' : '#fff',
                  fontSize: 26, cursor: shots === 0 ? 'not-allowed' : 'pointer',
                }}>−</button>
                <div style={{ width: 56, textAlign: 'center', fontSize: 28, fontWeight: 700, color: shots > 0 ? GOLD : '#fff' }}>{shots}</div>
                <button onClick={() => setShots(n => Math.min(9, n + 1))} disabled={shots >= 9} aria-label="เพิ่ม extra shot" style={{
                  width: 52, height: 52, borderRadius: 12, border: 'none', outline: `1.5px solid ${GOLD}`,
                  backgroundColor: 'rgba(201,168,76,0.12)', color: GOLD, fontSize: 26, cursor: shots >= 9 ? 'not-allowed' : 'pointer',
                }}>+</button>
              </div>
            </section>
          )}

          {/* Note (collapsible) */}
          <section>
            <button onClick={() => setNoteOpen(v => !v)} style={{
              width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              marginBottom: noteOpen ? 14 : 0,
            }}>
              <span style={{ fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '1.5px' }}>
                หมายเหตุพิเศษ
                <span style={{ marginLeft: 6, fontSize: 11, textTransform: 'none', letterSpacing: 0, opacity: 0.6, fontWeight: 400 }}>(ไม่บังคับ)</span>
              </span>
              <span style={{ color: 'rgba(255,255,255,0.35)', fontSize: 13, transition: 'transform 0.18s', display: 'inline-block', transform: noteOpen ? 'rotate(180deg)' : 'none' }}>▼</span>
            </button>
            {noteOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ position: 'relative' }}>
                  <textarea value={note} maxLength={50} rows={2} onChange={e => setNote(e.target.value)}
                    placeholder="ใส่หมายเหตุ..."
                    style={{
                      width: '100%', boxSizing: 'border-box',
                      padding: '10px 44px 10px 12px', borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.1)',
                      backgroundColor: 'rgba(255,255,255,0.04)',
                      color: '#fff', fontSize: 14, outline: 'none',
                      resize: 'none', fontFamily: 'inherit', lineHeight: 1.5,
                    }} />
                  <span style={{
                    position: 'absolute', right: 10, bottom: 8, fontSize: 11,
                    color: note.length >= 45 ? '#f87171' : 'rgba(255,255,255,0.25)', pointerEvents: 'none',
                  }}>{note.length}/50</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {NOTE_CHIPS.map(chip => (
                    <button key={chip} onClick={() => setNote(prev => {
                      const sep = prev.trim() ? ', ' : ''
                      return (prev.trim() + sep + chip).slice(0, 50)
                    })} style={{
                      padding: '5px 12px', borderRadius: 20,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: 'rgba(255,255,255,0.04)',
                      color: 'rgba(255,255,255,0.6)', fontSize: 12, cursor: 'pointer',
                      transition: 'all 0.15s',
                    }}
                      onMouseEnter={e => (e.currentTarget.style.borderColor = `rgba(201,168,76,0.4)`)}
                      onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)')}
                    >{chip}</button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div style={{ height: 4 }} />
        </div>

        {/* ── Sticky footer ── */}
        <div style={{
          padding: '14px 24px 24px', flexShrink: 0,
          borderTop: '1px solid rgba(255,255,255,0.06)',
          backgroundColor: '#161616',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 12 }}>
            <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)' }}>ยอดรวม</span>
            <div style={{ textAlign: 'right' }}>
              {qty > 1 && (
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)' }}>
                  {unitPrice.toLocaleString()} ₭ × {qty}
                </div>
              )}
              <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', lineHeight: 1.1 }}>
                {total.toLocaleString()} ₭
              </div>
            </div>
          </div>
          <button onClick={handleConfirm} style={{
            width: '100%', height: 60, borderRadius: 14, border: 'none',
            backgroundColor: GOLD, color: BLACK,
            fontSize: 17, fontWeight: 700, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            transition: 'opacity 0.15s',
          }}
            onMouseEnter={e => (e.currentTarget.style.opacity = '0.88')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
          >
            ✓ เพิ่มลงตะกร้า
            <span style={{ opacity: 0.7, fontSize: 15, fontWeight: 600 }}>{total.toLocaleString()} ₭</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── ChargePopup ─────────────────────────────────────────────────────────────

function ChargePopup({ subtotal, cartPayload, discount, discountCapLak, vipPct, discountReason, activeEmployeeId, shopId, selectedCustomer, isTestMode, onTestModeOff, defaultLang, onSuccess, onClose }: {
  subtotal: number
  cartPayload: { recipe_id: string; variant_id: string | null; qty: number; unit_price_lak: number; customization: string | null; sweetness: Sweetness; extra_shots: number; name?: string }[]
  discount: string
  discountReason: string
  activeEmployeeId?: string | null
  shopId: string | null
  selectedCustomer?: PosCustomer | null
  isTestMode?: boolean
  onTestModeOff?: () => void
  discountCapLak: number
  vipPct: number
  defaultLang?: Lang
  onSuccess: (queueNum: number, receipt: string, change: number, method: PaymentMethod, customer: string, table: string, discountAmt: number, received: number, discountReason: string, receiptLang: Lang, splitTransfer: number, stockWarnings: StockWarning[]) => void
  onClose: () => void
}) {
  const isSmall = useIsSmall()
  const [method,         setMethod]         = useState<PaymentMethod>('cash')
  const [receiptLang,    setReceiptLang]    = useState<Lang>(defaultLang ?? 'en')
  const [received,       setReceived]       = useState('')
  const [selectedBank,   setSelectedBank]   = useState<string | null>(null)
  const [banks,          setBanks]          = useState<PaymentBank[]>([])
  const [banksLoaded,    setBanksLoaded]    = useState(false)
  const [qrNumber,       setQrNumber]       = useState('')
  const [qrName,         setQrName]         = useState('')
  const [showExtra,      setShowExtra]      = useState(false)
  const [customer,       setCustomer]       = useState('')
  const [phone,          setPhone]          = useState('')
  const [table,          setTable]          = useState('')
  const [staffNote,      setStaffNote]      = useState('')
  const [loading,        setLoading]        = useState(false)
  const [errMsg,         setErrMsg]         = useState('')
  const [splitCash,      setSplitCash]      = useState('')
  const [splitTransfer,  setSplitTransfer]  = useState('')
  const [slipRef,        setSlipRef]        = useState('') // folded into staff_note on submit — no dedicated DB column
  const overlayRef = useRef<HTMLDivElement>(null)
  // one id per checkout: a double tap or a retry after a lost reply returns the same bill
  const clientUuid = useRef(crypto.randomUUID())
  const [mgrPin, setMgrPin] = useState('')
  const approvedDiscount = useRef(0)

  const discountAmt   = parseFloat(discount) || 0
  // the server may count a lower VIP tier than the one this screen loaded: then it asks for the PIN
  const [serverWantsPin, setServerWantsPin] = useState(false)
  const needsMgrPin   = serverWantsPin || Math.min(discountAmt, subtotal) > discountCapLak
  const finalTotal    = Math.max(subtotal - discountAmt, 0)
  const receivedNum   = received ? (parseInt(received, 10) || 0) : 0
  const splitCashNum  = parseInt(splitCash, 10)  || 0
  const splitXferNum  = parseInt(splitTransfer, 10) || 0
  const splitTotal    = splitCashNum + splitXferNum
  const changeAmt     = method === 'cash' ? receivedNum - finalTotal : method === 'split' ? splitTotal - finalTotal : 0
  // cash handed over (cash bill, or the cash part of a split bill) and the transfer part of a split bill
  const cashIn        = method === 'cash' ? receivedNum : method === 'split' ? splitCashNum : 0
  const xferIn        = method === 'split' ? splitXferNum : 0
  const cashOk =
    (method === 'cash' && received !== '' && receivedNum >= finalTotal) ||
    (method === 'qr') ||
    (method === 'transfer' && selectedBank !== null) ||
    (method === 'split' && splitTotal >= finalTotal && splitXferNum <= finalTotal)

  // Keyboard shortcuts inside ChargePopup. No dependency list on purpose: the handler is
  // re-attached after every render so Enter always confirms with what is on screen now
  // (a list of 4 values let it confirm with an older amount received).
  useEffect(() => {
    function h(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (e.ctrlKey || e.metaKey || e.altKey) return

      // Enter → confirm if ready
      if (e.key === 'Enter' && !isInput && !loading && cashOk) {
        e.preventDefault()
        confirm()
        return
      }
      // Number keys on cash tab: 1=exact, 2-5=presets
      if (!isInput && method === 'cash') {
        if (e.key === '1') { e.preventDefault(); setReceived(String(finalTotal)); return }
        if (e.key === '2') { e.preventDefault(); setReceived('20000'); return }
        if (e.key === '3') { e.preventDefault(); setReceived('50000'); return }
        if (e.key === '4') { e.preventDefault(); setReceived('100000'); return }
        if (e.key === '5') { e.preventDefault(); setReceived('200000'); return }
      }
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  })

  // Load settings when QR or transfer tab is first opened
  useEffect(() => {
    if ((method !== 'transfer' && method !== 'qr') || banksLoaded) return
    supabase.rpc('get_site_settings').then(({ data }) => {
      if (data?.payment_banks) {
        try { setBanks(JSON.parse(data.payment_banks)) } catch { setBanks([]) }
      }
      setQrNumber((data?.qr_payment_number as string) ?? '')
      setQrName((data?.qr_payment_name as string) ?? '')
      setBanksLoaded(true)
    })
  }, [method, banksLoaded])

  function pressKey(key: string) {
    if (key === '⌫') { setReceived(p => p.slice(0, -1)); return }
    if (key === '00' && received === '') return
    if (received.length >= 9) return
    setReceived(p => p + key)
  }

  const busy = useRef(false)
  async function confirm() {
    if (busy.current) return
    busy.current = true
    try {
      await submitCheckout()
    } catch {
      setErrMsg('เกิดข้อผิดพลาด ยังไม่ได้บันทึกบิล ลองใหม่อีกครั้ง'); setLoading(false)
    } finally { busy.current = false }
  }

  async function submitCheckout() {
    if (!cashOk) { setErrMsg('เงินที่รับมาไม่เพียงพอ'); return }
    setLoading(true); setErrMsg('')

    // Link order to customer: prefer pre-selected customer, fallback to name+phone entry
    let customerId: string | null = selectedCustomer?.id ?? null
    const customerName = selectedCustomer?.name ?? customer.trim()

    if (!shopId) { setErrMsg('ยังโหลดข้อมูลร้านไม่เสร็จ ลองใหม่อีกครั้ง'); setLoading(false); return }

    const sentDiscount = Math.min(discountAmt, subtotal)
    // above the cap the manager approves this bill id first (061); a replay of it later still passes
    if (needsMgrPin && approvedDiscount.current < sentDiscount) {
      if (mgrPin.length !== 4) { setErrMsg('ส่วนลดเกินเพดาน ใส่ PIN ผู้จัดการ 4 หลัก'); setLoading(false); return }
      const { data: ap, error: apErr } = await authClient.rpc('pos_discount_approve', {
        p_shop_id: shopId, p_client_uuid: clientUuid.current, p_discount_lak: sentDiscount, p_manager_pin: mgrPin,
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (apErr) {
        setErrMsg(apErr.code ? translateError(apErr.message) : 'ตรวจ PIN ไม่ได้ ต่ออินเทอร์เน็ตไม่ได้ ส่วนลดเกินเพดานต้องออนไลน์ ลองใหม่หรือลดส่วนลด')
        setLoading(false); return
      }
      const r = ap as { ok: boolean; error?: string; wait?: number }
      if (!r.ok) {
        setErrMsg(r.error === 'locked' ? `ใส่ PIN ผิดหลายครั้ง รอ ${r.wait ?? 60} วินาที` : 'PIN ผู้จัดการไม่ถูกต้อง')
        setMgrPin(''); setLoading(false); return
      }
      approvedDiscount.current = sentDiscount
    }
    const args = {
      p_client_uuid:     clientUuid.current,
      p_shop_id:         shopId,
      p_employee_id:     activeEmployeeId && UUID_RE.test(activeEmployeeId) ? activeEmployeeId : null,
      p_cart:            cartPayload.map(({ recipe_id, variant_id, qty, customization, sweetness, extra_shots }) => ({ recipe_id, variant_id, qty, customization, sweetness, extra_shots })),
      p_customer_id:     customerId,
      p_payment_method:  method,
      p_amount_received: method === 'cash' ? receivedNum : null,
      p_discount_lak:    sentDiscount,
      p_discount_reason: sentDiscount > 0 ? (discountReason || null) : null,
      p_table_number:    table || null,
      p_customer_name:   customerName || null,
      p_staff_note:      [staffNote, slipRef ? `อ้างอิง: ${slipRef}` : null].filter(Boolean).join(' · ') || null,
      p_is_test:         !!isTestMode,
      p_expected_total:  subtotal - sentDiscount,
      // each part of a split bill, as handed over; the change comes out of the cash part (059)
      ...(method === 'split' ? { p_split_cash: splitCashNum, p_split_transfer: splitXferNum } : {}),
    }

    // ── Offline: save locally, send when back online ───────────────────────────
    async function saveOffline() {
      const offlineQueue = nextOfflineQueueNumber()
      try {
        await enqueueOrder({
          fn: 'checkout_order', args: { ...args, p_created_at: new Date().toISOString(), p_queue_number: offlineQueue },
          // shown to the cashier if the server later refuses the bill (the RPC never sees this)
          summary: { items: cartPayload.map(i => ({ name: i.name ?? '', qty: i.qty, price: i.unit_price_lak, note: i.customization })), received: method === 'cash' ? receivedNum : null },
        }, clientUuid.current)
      } catch (e) {
        setErrMsg(`บันทึกบิลในเครื่องไม่สำเร็จ ห้ามรับเงิน ลองใหม่อีกครั้ง (${e instanceof Error ? e.message : String(e)})`); setLoading(false); return
      }
      window.dispatchEvent(new Event('alan:queue-changed'))
      onSuccess(offlineQueue, String(offlineQueue).padStart(3, '0'), Math.max(changeAmt, 0), method, customerName, table, sentDiscount, cashIn, discountReason, receiptLang, xferIn, [])
      setLoading(false)
    }

    // navigator.onLine stays true when WiFi is up without internet, or when a virtual adapter
    // (Hyper-V, WSL, VPN) is up, so a network failure or a timeout below also saves offline.
    // The same client_uuid makes the later replay return the bill if the server did get it.
    if (!navigator.onLine) { await saveOffline(); return }

    if (!customerId && customer.trim() && phone.trim()) {
      const { data: custData } = await authClient.rpc('upsert_customer', {
        p_phone: phone.trim(),
        p_name:  customer.trim(),
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (custData?.id) { customerId = custData.id as string; args.p_customer_id = customerId }
    }

    const { data, error, status } = await authClient.rpc('checkout_order', args).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    // status 0 = no reply (network down or timed out); 502-504 = gateway down. Not a rejected checkout.
    if (error && (status === 0 || status === 502 || status === 503 || status === 504)) { await saveOffline(); return }
    if (error) {
      if (error.message.includes('TEST_MODE_OFF')) onTestModeOff?.()
      if (error.message.includes('DISCOUNT_NEEDS_PIN')) { setServerWantsPin(true); approvedDiscount.current = 0 }
      setErrMsg(translateError(error.message)); setLoading(false); return
    }

    const result = data as { queue_number: number; change_lak: number | null; discount_lak: number; stock_warnings?: StockWarning[] }
    onSuccess(result.queue_number, String(result.queue_number).padStart(3, '0'), Math.max(result.change_lak ?? 0, 0), method, customerName, table, Number(result.discount_lak) || 0, cashIn, discountReason, receiptLang, xferIn, result.stock_warnings ?? [])
    setLoading(false)
  }

  // v2 rule: primary button is a gold outline on transparent/tinted fill, never a solid gold block —
  // "invalid" states keep a red outline instead, "not started" stays neutral outline.
  const confirmInvalid = (method === 'cash' && received !== '' && receivedNum < finalTotal)
    || (method === 'split' && splitTotal > 0 && splitTotal < finalTotal)
  const confirmEmpty = (method === 'cash' && received === '') || (method === 'transfer' && !selectedBank)
  const btnBorder = loading ? BORDER_GOLD : confirmInvalid ? `${RED}59` : confirmEmpty ? BORDER_DEFAULT : GOLD
  const btnBg     = loading ? 'rgba(201,168,76,0.10)' : confirmInvalid ? `${RED}18` : confirmEmpty ? 'transparent' : STATE_SELECTED_BG
  const btnColor  = loading ? GOLD : confirmInvalid ? RED : confirmEmpty ? TEXT_4 : GOLD

  const boxStyle: React.CSSProperties = isSmall
    ? { position: 'fixed', inset: 0, borderRadius: 0, backgroundColor: BG_BASE, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
    : { backgroundColor: BG_BASE, border: `1px solid ${BORDER_SUBTLE}`, borderRadius: RADIUS['3xl'], width: 880, maxHeight: '85dvh', display: 'flex', flexDirection: 'column', boxShadow: SHADOW_MODAL, overflow: 'hidden' }

  const inputStyleV2: React.CSSProperties = {
    width: '100%', fontFamily: 'inherit', fontSize: 13, color: TEXT_1,
    backgroundColor: BG_CARD_ALT, border: `1px solid ${BORDER_DEFAULT}`,
    borderRadius: RADIUS.md, padding: '10px 12px', outline: 'none', boxSizing: 'border-box',
  }
  const overlineV2: React.CSSProperties = {
    fontFamily: FONT_MONO, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: TEXT_2,
  }

  const showSlipRef = method === 'qr' || method === 'transfer'
  const confirmLabel = loading ? 'กำลังบันทึก...'
    : method === 'cash' && received === '' ? 'กรอกจำนวนเงิน'
    : method === 'transfer' && !selectedBank ? 'เลือกธนาคารก่อน'
    : method === 'split' && splitTotal < finalTotal ? `ขาดอีก ${(finalTotal - splitTotal).toLocaleString('en-US')} ₭`
    : showSlipRef ? 'เห็นสลิปแล้ว — ยืนยันรับเงิน'
    : `ยืนยันชำระ ${fmtLak(finalTotal)}`

  return (
    <div ref={overlayRef}
      onClick={e => { if (!isSmall && e.target === overlayRef.current && !loading) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        backgroundColor: isSmall ? BG_BASE : 'rgba(0,0,0,0.75)',
        display: 'flex', alignItems: isSmall ? 'stretch' : 'center', justifyContent: 'center',
      }}>
      <div style={boxStyle}>

        {/* ── Header ── */}
        <div style={{ padding: '16px 20px 14px', borderBottom: `1px solid ${BORDER_SUBTLE}`, backgroundColor: BG_SURFACE, flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={overlineV2}>รับชำระเงิน</div>
            <div style={{ fontSize: 30, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
              {fmtLak(finalTotal)}
            </div>
            {discountAmt > 0 && (
              <div style={{ fontSize: 11, color: TEXT_2, marginTop: 3 }}>
                ก่อนลด {fmtLak(subtotal)} · ส่วนลด {fmtLak(discountAmt)}
              </div>
            )}
          </div>
          <button onClick={onClose} disabled={loading}
            style={{ background: 'none', border: 'none', color: TEXT_2, fontSize: 26, cursor: 'pointer', lineHeight: 1, padding: '4px 8px', marginTop: -4 }}>×</button>
        </div>

        {/* ── Body: left = choose & enter, right = review & confirm ── */}
        <div style={{
          flex: 1, overflowY: 'auto',
          display: isSmall ? 'flex' : 'grid',
          flexDirection: isSmall ? 'column' : undefined,
          gridTemplateColumns: isSmall ? undefined : '1fr 1fr',
        }}>

          {/* ── LEFT: method + inputs ── */}
          <div style={{
            padding: 20, display: 'flex', flexDirection: 'column', gap: 14,
            borderRight: isSmall ? 'none' : `1px solid ${BORDER_SUBTLE}`,
            borderBottom: isSmall ? `1px solid ${BORDER_SUBTLE}` : 'none',
          }}>

            {/* Selected customer banner */}
            {selectedCustomer && (() => {
              const { color, icon, label } = TIER_META[selectedCustomer.vip_tier]
              const birthday = selectedCustomer.is_birthday_today === true
              return (
                <div style={{ padding: '10px 14px', borderRadius: RADIUS.xl, border: `1px solid ${color}44`, backgroundColor: `${color}0e` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: TEXT_1 }}>
                      {birthday ? '🎂 ' : ''}
                      {selectedCustomer.name ?? '—'}
                    </div>
                    {selectedCustomer.vip_tier !== 'regular' && (
                      <span style={{ fontSize: 11, fontWeight: 700, color, padding: '1px 7px', borderRadius: RADIUS.pill, border: `1px solid ${color}44`, backgroundColor: `${color}14` }}>
                        {icon} {label}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: TEXT_2, marginTop: 3, display: 'flex', gap: 12 }}>
                    <span>{selectedCustomer.loyalty_points.toLocaleString()} pts</span>
                    {vipPct > 0 && <span style={{ color: '#4cba7f' }}>ส่วนลด VIP {vipPct}% ถูกใช้แล้ว</span>}
                    {birthday && <span style={{ color: GOLD }}>วันเกิดวันนี้!</span>}
                  </div>
                </div>
              )
            })()}

            {/* Method selector — 2x2 grid, all 4 real methods */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {PAY_METHODS.map((m, i) => (
                <button key={m.value} onClick={() => { setMethod(m.value); setErrMsg('') }} style={{
                  padding: '14px', borderRadius: RADIUS.lg, cursor: 'pointer', textAlign: 'left',
                  border: `1px solid ${method === m.value ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                  backgroundColor: method === m.value ? STATE_SELECTED_BG : BG_CARD_ALT,
                  color: method === m.value ? GOLD : TEXT_2,
                  display: 'flex', flexDirection: 'column', gap: 3, transition: 'all .15s',
                }}>
                  <span style={{ fontSize: 14, fontWeight: method === m.value ? 600 : 500 }}>{m.icon} {m.label}</span>
                  <span style={{ fontSize: 12, color: method === m.value ? 'rgba(201,168,76,0.7)' : TEXT_2 }}>
                    F{i + 1}{method === m.value ? ' · เลือกอยู่' : ''}
                  </span>
                </button>
              ))}
            </div>

            {/* ── CASH ── */}
            {method === 'cash' && (<>
              <div style={{ backgroundColor: BG_CARD_ALT, borderRadius: RADIUS.lg, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: `1px solid ${BORDER_DEFAULT}` }}>
                <span style={overlineV2}>รับมา</span>
                <span style={{ fontSize: 28, fontWeight: 600, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', color: received ? TEXT_1 : TEXT_2 }}>
                  {received ? parseInt(received, 10).toLocaleString('en-US') + ' ₭' : '— ₭'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                {QUICK_AMTS.map(amt => (
                  <button key={amt} onClick={() => setReceived(String(amt))} style={{
                    flex: 1, height: 48, borderRadius: RADIUS.md,
                    border: `1px solid ${received === String(amt) ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                    backgroundColor: received === String(amt) ? STATE_SELECTED_BG : BG_CARD_ALT,
                    color: received === String(amt) ? GOLD : TEXT_2,
                    fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>{amt / 1000}K</button>
                ))}
                <button onClick={() => setReceived(String(Math.ceil(finalTotal)))} style={{
                  flex: 1, height: 48, borderRadius: RADIUS.md,
                  border: `1px solid ${received === String(Math.ceil(finalTotal)) && received !== '' ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                  backgroundColor: received === String(Math.ceil(finalTotal)) && received !== '' ? STATE_SELECTED_BG : BG_CARD_ALT,
                  color: received === String(Math.ceil(finalTotal)) && received !== '' ? GOLD : TEXT_2,
                  fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>พอดี</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {NUMPAD_KEYS.map(key => (
                  <button key={key} onClick={() => pressKey(key)} style={{
                    height: isSmall ? 64 : 54, borderRadius: RADIUS.md, border: `1px solid ${BORDER_SUBTLE}`,
                    backgroundColor: key === '⌫' ? `${RED}18` : BG_CARD_ALT,
                    color: key === '⌫' ? RED : TEXT_1,
                    fontSize: '1.4rem', fontWeight: 600, cursor: 'pointer',
                    userSelect: 'none' as const,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>{key}</button>
                ))}
              </div>

              {received !== '' && (
                <div style={{
                  padding: '12px 16px', borderRadius: RADIUS.lg,
                  backgroundColor: changeAmt >= 0 ? `${GREEN}15` : `${RED}15`,
                  border: `1px solid ${changeAmt >= 0 ? GREEN : RED}33`,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                  <span style={{ fontSize: 13, color: TEXT_2 }}>เงินทอน</span>
                  <span style={{ fontSize: 24, fontWeight: 600, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', color: changeAmt >= 0 ? GREEN : RED }}>
                    {changeAmt >= 0 ? changeAmt.toLocaleString('en-US') + ' ₭' : '⚠ ไม่พอ'}
                  </span>
                </div>
              )}
            </>)}

            {/* ── TRANSFER: pick a bank account ── */}
            {method === 'transfer' && (
              !banksLoaded ? (
                <div style={{ padding: 28, textAlign: 'center', color: TEXT_2, fontSize: 13 }}>กำลังโหลด...</div>
              ) : banks.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.lg, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontSize: 40 }}>🏦</div>
                  <div style={{ fontSize: 13, color: TEXT_2 }}>กรุณาเพิ่มธนาคารในตั้งค่า</div>
                  <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontSize: 12, textDecoration: 'none', fontWeight: 600, marginTop: 4 }}>⚙️ ไปหน้าตั้งค่า →</a>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {banks.map(bank => (
                    <button key={bank.id} onClick={() => setSelectedBank(selectedBank === bank.id ? null : bank.id)} style={{
                      padding: '12px 16px', borderRadius: RADIUS.lg, cursor: 'pointer', textAlign: 'left',
                      border: `1px solid ${selectedBank === bank.id ? (bank.color || GOLD) : BORDER_DEFAULT}`,
                      backgroundColor: selectedBank === bank.id ? (bank.color || GOLD) + '18' : BG_CARD_ALT,
                      display: 'flex', alignItems: 'center', gap: 12, transition: 'all .15s',
                    }}>
                      <div style={{ width: 36, height: 36, borderRadius: RADIUS.md, backgroundColor: bank.color || GOLD, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>🏦</div>
                      <div style={{ flex: 1, textAlign: 'left' }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: TEXT_1 }}>{bank.name}</div>
                        <div style={{ fontSize: 12, color: TEXT_2, marginTop: 2, fontFamily: FONT_MONO }}>
                          {bank.account_number}{bank.account_name ? ' · ' + bank.account_name : ''}
                        </div>
                      </div>
                      {selectedBank === bank.id && <span style={{ fontSize: 16, color: bank.color || GOLD }}>✓</span>}
                    </button>
                  ))}
                </div>
              )
            )}

            {/* ── SPLIT ── */}
            {method === 'split' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 12, color: TEXT_2, textAlign: 'center' }}>
                  ยอดรวม <span style={{ color: GOLD, fontWeight: 700, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 6 }}>💵 เงินสด</div>
                    <input type="number" inputMode="numeric" value={splitCash}
                      onChange={e => setSplitCash(e.target.value.replace(/\D/g, ''))} placeholder="0"
                      style={{ ...inputStyleV2, fontSize: 18, fontWeight: 600, textAlign: 'right', fontFamily: FONT_MONO }} />
                  </div>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 6 }}>🏦 โอนเงิน</div>
                    <input type="number" inputMode="numeric" value={splitTransfer}
                      onChange={e => setSplitTransfer(e.target.value.replace(/\D/g, ''))} placeholder="0"
                      style={{ ...inputStyleV2, fontSize: 18, fontWeight: 600, textAlign: 'right', fontFamily: FONT_MONO }} />
                  </div>
                </div>
                {(splitCash !== '' || splitTransfer !== '') && (
                  <div style={{
                    padding: '10px 14px', borderRadius: RADIUS.lg,
                    backgroundColor: splitTotal >= finalTotal ? `${GREEN}15` : `${RED}15`,
                    border: `1px solid ${splitTotal >= finalTotal ? GREEN : RED}33`,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}>
                    <span style={{ fontSize: 12, color: TEXT_2 }}>
                      {splitXferNum > finalTotal ? 'ยอดโอนมากกว่ายอดบิล' : splitTotal > finalTotal ? `รับรวม ${splitTotal.toLocaleString('en-US')} ₭ · ทอนเงินสด` : splitTotal === finalTotal ? 'รับรวม' : 'ขาดอีก'}
                    </span>
                    <span style={{ fontSize: 20, fontWeight: 600, fontFamily: FONT_MONO, color: splitTotal >= finalTotal && splitXferNum <= finalTotal ? GREEN : RED, fontVariantNumeric: 'tabular-nums' }}>
                      {splitTotal >= finalTotal ? (splitTotal - finalTotal > 0 ? splitTotal - finalTotal : splitTotal).toLocaleString('en-US') + ' ₭' : `${(finalTotal - splitTotal).toLocaleString('en-US')} ₭`}
                    </span>
                  </div>
                )}
                <button onClick={() => { setSplitCash(String(Math.round(finalTotal / 2))); setSplitTransfer(String(Math.round(finalTotal / 2))) }} style={{
                  padding: '8px 0', borderRadius: RADIUS.md, border: `1px solid ${GOLD}44`,
                  backgroundColor: 'rgba(201,168,76,0.10)', color: GOLD, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                }}>แบ่งครึ่ง</button>
              </div>
            )}

            {/* ── QR: nothing extra on the left, code itself lives on the right ── */}
            {method === 'qr' && (
              <div style={{ fontSize: 12, color: TEXT_2, textAlign: 'center', padding: '8px 0' }}>
                คิว QR อยู่ทางขวา — ลูกค้าหันจอมาสแกนได้เลย
              </div>
            )}

            {/* ── Optional extra fields ── */}
            <div>
              <button onClick={() => setShowExtra(x => !x)} style={{
                background: 'none', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.sm,
                padding: '7px 14px', color: TEXT_2, fontSize: 12,
                cursor: 'pointer', width: '100%', textAlign: 'left',
              }}>
                {showExtra ? '▲ ซ่อน' : '⋯ เพิ่มเติม'} · ชื่อลูกค้า · เบอร์โทร · โต๊ะ · หมายเหตุ
              </button>
              {showExtra && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>ชื่อลูกค้า</div>
                      <input value={customer} onChange={e => setCustomer(e.target.value)} style={inputStyleV2} placeholder="(ไม่บังคับ)" />
                    </div>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>เบอร์โทร</div>
                      <input value={phone} onChange={e => setPhone(e.target.value)} style={inputStyleV2} placeholder="020xxxxxxx" />
                    </div>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>โต๊ะ</div>
                      <input value={table} onChange={e => setTable(e.target.value)} style={inputStyleV2} placeholder="A1" />
                    </div>
                  </div>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 5 }}>Staff Note</div>
                    <input value={staffNote} onChange={e => setStaffNote(e.target.value)} style={inputStyleV2} placeholder="หมายเหตุสำหรับร้าน..." />
                  </div>
                </div>
              )}
            </div>

            {/* Receipt language selector */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: BG_CARD_ALT, borderRadius: RADIUS.lg, border: `1px solid ${BORDER_DEFAULT}` }}>
              <span style={overlineV2}>ภาษาใบเสร็จ / Receipt</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {(['en', 'th', 'lo'] as Lang[]).map(l => (
                  <button key={l} onClick={() => setReceiptLang(l)} style={{
                    padding: '4px 12px', borderRadius: RADIUS.sm, border: 'none',
                    backgroundColor: receiptLang === l ? 'rgba(201,168,76,0.15)' : 'transparent',
                    color: receiptLang === l ? GOLD : TEXT_2,
                    fontSize: 11, fontWeight: receiptLang === l ? 700 : 500, cursor: 'pointer',
                  }}>{l === 'en' ? 'EN' : l === 'th' ? 'ไทย' : 'ລາວ'}</button>
                ))}
              </div>
            </div>
          </div>

          {/* ── RIGHT: review + confirm ── */}
          <div style={{
            padding: 20, display: 'flex', flexDirection: 'column', gap: 14,
            background: method === 'qr' ? 'radial-gradient(90% 70% at 50% 0%, rgba(201,168,76,0.07), transparent 70%)' : undefined,
          }}>

            {method === 'qr' && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                {!banksLoaded ? (
                  <div style={{ padding: 28, color: TEXT_2, fontSize: 13 }}>กำลังโหลด...</div>
                ) : qrNumber ? (
                  <>
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrNumber)}&bgcolor=181818&color=c9a84c&margin=8`}
                      alt="QR Code" width={220} height={220}
                      style={{ borderRadius: RADIUS.xl, border: `1px solid ${'rgba(201,168,76,0.25)'}` }}
                    />
                    {qrName && <div style={{ fontSize: 13, color: TEXT_2, fontWeight: 600 }}>{qrName}</div>}
                    <div style={{ fontSize: 11, color: TEXT_2, fontFamily: FONT_MONO }}>{qrNumber}</div>
                    <div style={{ fontSize: 24, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums' }}>{fmtLak(finalTotal)}</div>
                  </>
                ) : (
                  <div style={{ padding: '24px 16px', textAlign: 'center', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.lg, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 36 }}>📱</div>
                    <div style={{ fontSize: 13, color: TEXT_2 }}>ยังไม่ได้ตั้งค่า QR Payment</div>
                    <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontSize: 12, textDecoration: 'none', fontWeight: 600, marginTop: 4 }}>⚙️ ไปตั้งค่า →</a>
                  </div>
                )}
              </div>
            )}

            {method === 'cash' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                {received !== '' && (
                  <div style={{ fontSize: 13, color: changeAmt >= 0 ? GREEN : RED, fontFamily: FONT_MONO }}>
                    {changeAmt >= 0 ? `ทอน ${changeAmt.toLocaleString('en-US')} ₭` : 'รับเงินยังไม่พอ'}
                  </div>
                )}
              </div>
            )}

            {method === 'transfer' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                {selectedBank && (
                  <div style={{ fontSize: 13, color: TEXT_2 }}>{banks.find(b => b.id === selectedBank)?.name}</div>
                )}
              </div>
            )}

            {method === 'split' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                <div style={{ fontSize: 13, color: TEXT_2 }}>เงินสด {splitCashNum.toLocaleString('en-US')} · โอน {splitXferNum.toLocaleString('en-US')}</div>
              </div>
            )}

            {showSlipRef && (
              <div>
                <div style={{ ...overlineV2, marginBottom: 7 }}>เลขอ้างอิงสลิป (ไม่บังคับ)</div>
                <input value={slipRef} onChange={e => setSlipRef(e.target.value)} placeholder="เช่น 4 ตัวท้ายของเลขอ้างอิง"
                  style={{ ...inputStyleV2, fontFamily: FONT_MONO }} />
              </div>
            )}

            {needsMgrPin && approvedDiscount.current < Math.min(discountAmt, subtotal) && (
              <div>
                <div style={{ ...overlineV2, marginBottom: 7, color: '#ffb36b' }}>
                  ส่วนลด {fmtLak(Math.min(discountAmt, subtotal))} เกินเพดาน {fmtLak(discountCapLak)} · ต้องใช้ PIN ผู้จัดการ
                </div>
                <input value={mgrPin} onChange={e => setMgrPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="PIN ผู้จัดการ" type="password" inputMode="numeric" autoComplete="off" disabled={loading}
                  aria-label="PIN ผู้จัดการสำหรับส่วนลด"
                  style={{ ...inputStyleV2, fontFamily: FONT_MONO, letterSpacing: mgrPin ? '0.4em' : undefined }} />
              </div>
            )}

            {errMsg && (
              <div style={{ padding: '8px 12px', backgroundColor: `${RED}18`, border: `1px solid ${RED}33`, borderRadius: RADIUS.sm, fontSize: 13, color: '#ff8080' }}>
                {errMsg}
              </div>
            )}

            <button onClick={confirm} disabled={loading || !cashOk} style={{
              width: '100%', height: 58, borderRadius: RADIUS.lg,
              border: `1px solid ${btnBorder}`, backgroundColor: btnBg, color: btnColor,
              fontWeight: 600, fontSize: 15, letterSpacing: '0.3px',
              cursor: loading ? 'wait' : !cashOk ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit', transition: 'all .2s',
              boxShadow: !loading && cashOk ? '0 0 24px rgba(201,168,76,0.12)' : 'none',
            }}>{confirmLabel}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── SettingsPopup ────────────────────────────────────────────────────────────

// Per-device settings only. Shop name, address, phone, receipt footer, VAT and payment details
// come from ตั้งค่าร้าน (site_settings), one source for every device.
const RETIRED_DEVICE_KEYS = [
  'receipt_shop_name', 'receipt_footer_text', 'receipt_phone', 'receipt_address',
  'receipt_show_qr', 'receipt_show_vat', 'pos_currency',
  'pos_https_banner_dismissed', 'pos_always_use_http', 'pos_usb_printer', 'receipt_staff_name',
]

function SettingsPopup({ onClose, shop }: {
  onClose: () => void
  shop: { shopName: string; footerText: string; phone: string; address: string }
}) {
  const ls = (k: string, fallback = '') => { try { return localStorage.getItem(k) ?? fallback } catch { return fallback } }
  const { shopName, footerText, phone, address } = shop

  const [paperWidth, setPaperWidth] = useState<'58' | '80'>(() => ls('pos_paper_width', '80') === '80' ? '80' : '58')
  const [autoPrint,  setAutoPrint]  = useState(() => ls('pos_auto_print', 'true') !== 'false')

  const [showPreview,    setShowPreview]    = useState(false)
  const [previewLang,    setPreviewLang]    = useState<ReceiptLang>('th')

  // The retired print-server / network-printer method; saving switches this device to the Windows driver
  const [legacyPrinter] = useState(() => !!(getSavedPrinterName() || getPrinterIp()))

  const [printerBusy,  setPrinterBusy]  = useState(false)
  const [testPrintMsg, setTestPrintMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [lastPrintInfo] = useState<{ time: string; result: 'success' | 'error'; error?: string } | null>(() => {
    try { const s = ls('pos_last_print_info'); return s ? JSON.parse(s) : null } catch { return null }
  })
  const overlayRef = useRef<HTMLDivElement>(null)

  async function handleTestPrint() {
    if (legacyPrinter) {
      setTestPrintMsg({ text: 'กด บันทึก ก่อน (เปลี่ยนเป็นพิมพ์ผ่าน Windows) แล้วทดสอบพิมพ์อีกครั้ง', ok: false })
      return
    }
    setPrinterBusy(true)
    setTestPrintMsg(null)
    try {
      await thermalTestPrint(shopName || 'ALAN COFFEE & TRAVEL', footerText || 'Thank you for visiting')
      setTestPrintMsg({ text: 'ส่งงานพิมพ์แล้ว ✓', ok: true })
    } catch (e) {
      console.error('[POS] Test print failed:', e)
      setTestPrintMsg({ text: `ล้มเหลว: ${e instanceof Error ? e.message : String(e)}`, ok: false })
    }
    setPrinterBusy(false)
    setTimeout(() => setTestPrintMsg(null), 6000)
  }

  function save() {
    try {
      localStorage.setItem('pos_paper_width', paperWidth)
      localStorage.setItem('pos_auto_print',  String(autoPrint))
      saveServerPrinterName('')
      setPrinterIp('')
      RETIRED_DEVICE_KEYS.forEach(k => localStorage.removeItem(k))
    } catch { /* ignore */ }
    onClose()
  }

  const sectionLabel: React.CSSProperties = {
    fontSize: 11, color: GOLD, letterSpacing: '1.5px', textTransform: 'uppercase',
    marginBottom: 10, fontWeight: 600,
  }

  return (
    <div ref={overlayRef} onClick={e => { if (e.target === overlayRef.current) onClose() }} style={{
      position: 'fixed', inset: 0, zIndex: 200,
      backgroundColor: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        backgroundColor: '#181818', border: `1px solid ${GOLD}44`,
        borderRadius: 14, width: 420, maxWidth: '100%', maxHeight: '85dvh', display: 'flex', flexDirection: 'column',
      }}>
        {/* Header */}
        <div style={{ padding: '18px 24px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)', flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>⚙️ ตั้งค่าเครื่องนี้</div>
          <button onClick={onClose} aria-label="ปิด" style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 20, cursor: 'pointer' }}>×</button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>

          {/* Shop info lives in ตั้งค่าร้าน */}
          <div style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${GOLD}33`, backgroundColor: `${GOLD}0d`, fontSize: 12, color: 'rgba(255,255,255,0.7)', lineHeight: 1.6 }}>
            ชื่อร้าน ที่อยู่ เบอร์โทร ข้อความท้ายใบเสร็จ รูปแบบใบเสร็จ VAT อัตราแลกเปลี่ยน และการรับเงิน ตั้งที่เดียวในหน้า ตั้งค่าร้าน (ใช้กับทุกเครื่อง)
            <div style={{ marginTop: 6 }}>
              <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontWeight: 700, textDecoration: 'none' }}>⚙️ ไปหน้าตั้งค่าร้าน →</a>
            </div>
          </div>

          {/* Printer */}
          <div>
            <div style={sectionLabel}>เครื่องพิมพ์ใบเสร็จ (เครื่องนี้)</div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.55)', marginBottom: 12 }}>
              🖨 พิมพ์ผ่านไดร์เวอร์ Windows — เปิด POS จากไอคอน Alan POS เพื่อพิมพ์ทันที
            </div>
            {legacyPrinter && (
              <div role="alert" style={{ marginBottom: 12, padding: '8px 10px', borderRadius: 7, border: '1px solid rgba(245,158,11,0.35)', backgroundColor: 'rgba(245,158,11,0.08)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5 }}>
                เครื่องนี้ยังตั้งวิธีพิมพ์แบบเก่า (Print Server / IP) ไว้ — กด บันทึก เพื่อเปลี่ยนเป็นพิมพ์ผ่านไดร์เวอร์ Windows
              </div>
            )}

            {/* Auto print */}
            <div style={{ marginBottom: 14 }}>
              <button role="switch" aria-checked={autoPrint} onClick={() => setAutoPrint(v => !v)} style={{
                width: '100%', padding: '10px 14px', borderRadius: 8, cursor: 'pointer', textAlign: 'left',
                border: `1px solid ${autoPrint ? GOLD : 'rgba(255,255,255,0.1)'}`,
                backgroundColor: autoPrint ? `${GOLD}14` : 'transparent',
                color: autoPrint ? GOLD : 'rgba(255,255,255,0.45)',
                fontSize: 13, fontWeight: autoPrint ? 700 : 400, display: 'flex', justifyContent: 'space-between',
              }}>
                <span>{autoPrint ? '✓ ' : '○ '}พิมพ์ใบเสร็จทันทีหลังรับเงิน</span>
                <span style={{ fontSize: 11, opacity: 0.6, fontWeight: 400 }}>{autoPrint ? 'เปิดอยู่' : 'ปิดอยู่'}</span>
              </button>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 4 }}>
                ปิดอยู่ก็พิมพ์ได้จาก &quot;คิว &amp; ออเดอร์&quot; → 🖨
              </div>
            </div>

            {/* Paper size */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginBottom: 6 }}>ขนาดกระดาษ</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['58', '80'] as const).map(w => (
                  <button key={w} onClick={() => setPaperWidth(w)} style={{
                    flex: 1, padding: '7px 0', borderRadius: 7, cursor: 'pointer',
                    fontSize: 12, fontWeight: paperWidth === w ? 700 : 400,
                    border: `1px solid ${paperWidth === w ? GOLD : 'rgba(255,255,255,0.1)'}`,
                    backgroundColor: paperWidth === w ? `${GOLD}18` : 'transparent',
                    color: paperWidth === w ? GOLD : 'rgba(255,255,255,0.45)',
                  }}>📄 {w}mm</button>
                ))}
              </div>
            </div>

            {/* Test print */}
            <button onClick={handleTestPrint} disabled={printerBusy} style={{
              width: '100%', padding: '8px 0', borderRadius: 7, marginBottom: 8,
              border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD,
              fontSize: 12, fontWeight: 700, cursor: printerBusy ? 'wait' : 'pointer',
            }}>
              {printerBusy ? 'กำลังพิมพ์...' : '📄 ทดสอบพิมพ์'}
            </button>

            {testPrintMsg && (
              <div style={{
                marginBottom: 8, padding: '7px 10px', borderRadius: 7,
                backgroundColor: testPrintMsg.ok ? 'rgba(76,186,127,0.1)' : 'rgba(255,107,107,0.1)',
                border: `1px solid ${testPrintMsg.ok ? 'rgba(76,186,127,0.3)' : 'rgba(255,107,107,0.3)'}`,
                fontSize: 12, fontWeight: 600, color: testPrintMsg.ok ? GREEN : '#ff6b6b', lineHeight: 1.4,
              }}>
                {testPrintMsg.ok ? '' : '✗ '}{testPrintMsg.text}
              </div>
            )}

            {lastPrintInfo && (
              <div style={{
                padding: '6px 10px', borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.07)', fontSize: 11, color: 'rgba(255,255,255,0.35)', lineHeight: 1.5,
              }}>
                <span style={{ marginRight: 6 }}>
                  พิมพ์ครั้งล่าสุด:{' '}
                  {(() => { try { return new Date(lastPrintInfo.time).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return lastPrintInfo.time } })()}
                </span>
                <span style={{ fontWeight: 700, color: lastPrintInfo.result === 'success' ? GREEN : '#ff6b6b' }}>
                  {lastPrintInfo.result === 'success' ? '✓ สำเร็จ' : `✗ ${lastPrintInfo.error ?? 'ล้มเหลว'}`}
                </span>
              </div>
            )}
          </div>

          {/* Receipt preview: shop layout (ตั้งค่าร้าน) on this device's paper width */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', lineHeight: 1.5 }}>รูปแบบใบเสร็จตั้งที่ ตั้งค่าร้าน</div>
            <button onClick={() => setShowPreview(true)} style={{
              fontSize: 12, padding: '8px 12px', borderRadius: 6, cursor: 'pointer', whiteSpace: 'nowrap',
              border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD,
            }}>ดูตัวอย่างใบเสร็จ</button>
          </div>

          {/* Preview modal (rendered inside the settings overlay) */}
          {showPreview && (() => {
            const design = getReceiptDesign()
            const sampleHtml = buildReceiptHtml({
              shopName: shopName || 'ALAN COFFEE & TRAVEL',
              queue: 42, receipt: '042',
              table: 'A1', customer: 'ลูกค้าทดสอบ', staffName: 'Owner',
              cartSnapshot: [
                { qty: 2, recipe: { product_name: 'Lao Coffee', price_lak: 25000 }, customization: 'หวานน้อย · เย็น' },
                { qty: 1, recipe: { product_name: 'Matcha Latte', price_lak: 35000 }, customization: '' },
              ],
              subtotal: 85000, discountAmt: 0, discountReason: '', finalTotal: 85000,
              method: 'cash', received: 100000, change: 15000, vatPct: 0,
              footerText: footerText || 'Thank you for visiting',
              phone: phone || '', address: address || '',
            }, previewLang, design, paperWidth === '58' ? 58 : 80)
            return (
              <div onClick={() => setShowPreview(false)} style={{
                position: 'fixed', inset: 0, zIndex: 300,
                backgroundColor: 'rgba(0,0,0,0.85)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
              }}>
                <div onClick={e => e.stopPropagation()} style={{
                  backgroundColor: '#fff', borderRadius: 8, padding: '16px',
                  maxHeight: '80dvh', overflowY: 'auto', maxWidth: 360, width: '100%',
                }}>
                  <div style={{ fontSize: 10, color: '#999', marginBottom: 8, fontFamily: 'monospace' }}>
                    ตัวอย่างใบเสร็จ ({paperWidth}mm, ข้อมูลร้านจาก ตั้งค่าร้าน) — กดพื้นหลังเพื่อปิด
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                    {(['en', 'th', 'lo'] as const).map(l => (
                      <button key={l} onClick={() => setPreviewLang(l)} style={{
                        fontSize: 11, padding: '3px 10px', borderRadius: 6, cursor: 'pointer',
                        border: '1px solid #ccc', backgroundColor: previewLang === l ? '#111' : '#fff',
                        color: previewLang === l ? '#fff' : '#333',
                      }}>{l === 'en' ? 'EN' : l === 'th' ? 'ไทย' : 'ລາວ'}</button>
                    ))}
                  </div>
                  <div style={{ overflowX: 'auto' }} dangerouslySetInnerHTML={{ __html: sampleHtml }} />
                </div>
              </div>
            )
          })()}

        </div>

        {/* Footer */}
        <div style={{ padding: '14px 24px', borderTop: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}>
          <button onClick={save} style={{
            width: '100%', padding: '12px 0', borderRadius: 8, border: 'none',
            backgroundColor: GOLD, color: BLACK, fontWeight: 800, fontSize: 14,
            cursor: 'pointer', fontFamily: 'var(--font-heading)',
          }}>บันทึก</button>
        </div>
      </div>
    </div>
  )
}

// ─── VoidRow ─────────────────────────────────────────────────────────────────

// Error text for void_order_with_approval (migration 053)
function voidErrorText(e: { message?: string; details?: string; code?: string }): string {
  const msg = e.message ?? ''
  if (isNotShopStaff(msg)) return NOT_SHOP_STAFF_TEXT
  if (msg.includes('PIN_LOCKED')) return `ใส่ PIN ผิดหลายครั้ง รอ ${pinWaitText(e.details)} แล้วลองใหม่`
  if (msg.includes('order not found')) return 'ไม่พบบิลนี้'
  if (msg.includes('another shop')) return 'บิลนี้เป็นของร้านอื่น'
  if (msg.includes('reason')) return 'กรุณาใส่เหตุผล'
  return `ยกเลิกบิลไม่สำเร็จ (${msg || 'เชื่อมต่อไม่ได้'})`
}

function VoidRow({ order, shopId, onVoided }: { order: TodayOrder; shopId: string | null; onVoided: () => void }) {
  const [open,    setOpen]    = useState(false)
  const [reason,  setReason]  = useState('')
  const [pin,     setPin]     = useState('')
  const [loading, setLoading] = useState(false)
  const [errMsg,  setErrMsg]  = useState('')
  const busy = useRef(false)

  function close() {
    if (busy.current) return
    setOpen(false); setReason(''); setPin(''); setErrMsg('')
  }

  async function doVoid() {
    if (busy.current) return
    if (!shopId) { setErrMsg('ยังโหลดข้อมูลร้านไม่เสร็จ ลองใหม่อีกครั้ง'); return }
    if (!reason.trim()) { setErrMsg('กรุณาใส่เหตุผล'); return }
    if (pin.length !== 4) { setErrMsg('ใส่ PIN ผู้จัดการ 4 หลัก'); return }
    busy.current = true; setLoading(true); setErrMsg('')
    try {
      const { data, error } = await authClient.rpc('void_order_with_approval', {
        p_order_id: order.id, p_shop_id: shopId, p_manager_pin: pin, p_reason: reason.trim(),
      })
      if (error) {
        // Not paid any more (e.g. voided on another device): refresh; a voided row unmounts this dialog
        if (error.message?.includes('ORDER_NOT_PAID')) { setErrMsg('บิลนี้ไม่ได้อยู่ในสถานะชำระแล้ว'); setPin(''); onVoided(); return }
        setErrMsg(voidErrorText(error)); setPin(''); return
      }
      const result = data as { ok: boolean; error?: string }
      if (!result?.ok) { setErrMsg('PIN ผู้จัดการไม่ถูกต้อง'); setPin(''); return }
      busy.current = false
      close()
      onVoided()
    } catch {
      setErrMsg('ยกเลิกบิลไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} style={{
        padding: '3px 8px', borderRadius: 4, border: '1px solid rgba(220,80,80,0.3)',
        backgroundColor: 'rgba(220,80,80,0.08)', color: '#e07070', fontSize: 11, cursor: 'pointer',
      }}>Void</button>
      {open && createPortal(
        // Portal: the drawer is transformed, which would trap a fixed overlay inside it
        <div onClick={e => { if (e.target === e.currentTarget) close() }}
          onKeyDown={e => { if (e.key === 'Escape') { e.nativeEvent.stopImmediatePropagation(); close() } }}
          style={{ position: 'fixed', inset: 0, zIndex: 300, backgroundColor: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={e => { e.preventDefault(); void doVoid() }}
            style={{ backgroundColor: '#111', border: `1px solid ${RED}55`, borderRadius: 14, width: '100%', maxWidth: 360, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>ยกเลิกบิล {fmtQueue(order.queue_number)}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>{fmtLak(order.total_lak)} · ต้องใช้ PIN ผู้จัดการ</div>
            </div>
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="เหตุผล (จำเป็น)" maxLength={200}
              autoFocus disabled={loading} style={popupInput} />
            <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="PIN ผู้จัดการ" type="password" inputMode="numeric" autoComplete="off" disabled={loading}
              style={{ ...popupInput, letterSpacing: pin ? '0.4em' : undefined }} />
            {errMsg && <div role="alert" style={{ color: RED, fontSize: 13 }}>{errMsg}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={close} disabled={loading}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 14, cursor: 'pointer' }}>
                ไม่ยกเลิก
              </button>
              <button type="submit" disabled={loading}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: 'none', backgroundColor: RED, color: '#fff', fontSize: 14, fontWeight: 700, cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.6 : 1 }}>
                {loading ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกบิล'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  )
}

// ─── ReprintButton ───────────────────────────────────────────────────────────

function ReprintButton({ order, onReprint, onError }: {
  order: TodayOrder
  onReprint: (order: TodayOrder) => Promise<void>
  onError: (msg: string) => void
}) {
  const [state, setState] = useState<'idle' | 'printing' | 'sent'>('idle')
  async function go() {
    if (state === 'printing') return
    setState('printing'); onError('')
    try {
      await onReprint(order)
      setState('sent')
      setTimeout(() => setState('idle'), 2500)
    } catch (e) {
      setState('idle')
      onError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <button onClick={go} disabled={state === 'printing'} aria-label={`พิมพ์ใบเสร็จบิล ${fmtQueue(order.queue_number)} ซ้ำ`} title="พิมพ์ซ้ำ" style={{
      padding: '3px 8px', borderRadius: 4, border: `1px solid ${GOLD}55`, flexShrink: 0,
      backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 11, cursor: state === 'printing' ? 'wait' : 'pointer',
    }}>{state === 'printing' ? '...' : state === 'sent' ? '✓' : '🖨'}</button>
  )
}

// ─── OrdersDrawer ─────────────────────────────────────────────────────────────

function OrdersDrawer({ open, onClose, queueEntries, todayOrders, todayTotal, todayCount, shopId, onUpdateQueue, queueError, loadErrors, onVoided, onReprint }: {
  open: boolean
  shopId: string | null
  onClose: () => void
  queueEntries: QueueEntry[]
  todayOrders: TodayOrder[]
  todayTotal: number
  todayCount: number
  onUpdateQueue: (orderId: string, status: QueueAction) => void
  queueError: string | null
  loadErrors: string[]
  onVoided: () => void
  onReprint: (order: TodayOrder) => Promise<void>
}) {
  const [reprintErr, setReprintErr] = useState<Record<string, string>>({})
  return (
    <>
      {open && (
        <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.55)' }} />
      )}
      <div style={{
        position: 'fixed', right: 0, top: 0, bottom: 0, width: 420, zIndex: 201,
        backgroundColor: '#111', borderLeft: '1px solid rgba(255,255,255,0.08)',
        transform: open ? 'translateX(0)' : 'translateX(100%)',
        transition: 'transform 0.24s cubic-bezier(0.4,0,0.2,1)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>คิว &amp; ออเดอร์วันนี้</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        {[queueError, ...loadErrors].map(msg => msg && <div key={msg} role="alert" style={{ padding: '8px 20px', fontSize: 13, color: RED, lineHeight: 1.5 }}>{msg}</div>)}

        {/* Queue section */}
        <div style={{ flex: '0 0 auto', borderBottom: '2px solid rgba(255,255,255,0.07)' }}>
          <div style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', color: queueEntries.length > 0 ? GOLD : 'rgba(255,255,255,0.3)' }}>
              คิวปัจจุบัน {queueEntries.length > 0 && <span style={{ backgroundColor: `${GOLD}22`, color: GOLD, padding: '1px 8px', borderRadius: 999, fontSize: 11, marginLeft: 4 }}>{queueEntries.length}</span>}
            </span>
          </div>
          {queueEntries.length === 0 ? (
            <div style={{ padding: '12px 16px 16px', fontSize: 13, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>ยังไม่มีคิว</div>
          ) : (
            <div style={{ maxHeight: 240, overflowY: 'auto' }}>
              {queueEntries.map(entry => {
                const isMaking = entry.queue_status === 'making'
                const isReady = entry.queue_status === 'ready'
                return (
                  <div key={entry.order_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)', backgroundColor: isReady ? 'rgba(76,186,127,0.06)' : isMaking ? `${GOLD}08` : 'transparent' }}>
                    <div style={{ minWidth: 48, textAlign: 'center' }}>
                      <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: 15, fontVariantNumeric: 'tabular-nums', color: isReady ? GREEN : isMaking ? GOLD : 'rgba(255,255,255,0.4)' }}>{fmtQueue(entry.queue_number)}</div>
                      <div style={{ fontSize: 9, color: isReady ? GREEN : isMaking ? `${GOLD}aa` : 'rgba(255,255,255,0.2)' }}>{isReady ? 'พร้อมแล้ว' : isMaking ? 'กำลังทำ' : 'รอคิว'}</div>
                    </div>
                    <div style={{ flex: 1, fontSize: 12, color: 'rgba(255,255,255,0.45)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.summary || '—'}</div>
                    {isReady ? (
                      <button onClick={() => onUpdateQueue(entry.order_id, 'collected')}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: `1px solid ${GREEN}55`, backgroundColor: 'transparent', color: GREEN, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        ลูกค้ารับแล้ว
                      </button>
                    ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => onUpdateQueue(entry.order_id, 'making')} disabled={isMaking}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: 'none', backgroundColor: isMaking ? 'rgba(255,255,255,0.03)' : `${GOLD}20`, color: isMaking ? 'rgba(255,255,255,0.12)' : GOLD, fontSize: 12, fontWeight: 700, cursor: isMaking ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                        {isMaking ? 'กำลังทำ' : 'เริ่มทำ'}
                      </button>
                      <button onClick={() => onUpdateQueue(entry.order_id, 'ready')}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: 'none', backgroundColor: 'rgba(76,186,127,0.12)', color: GREEN, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                        พร้อม ✓
                      </button>
                    </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Today's orders section */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)' }}>ออเดอร์วันนี้</span>
            {todayCount > 0 && <span style={{ fontSize: 12, color: GREEN, fontWeight: 700 }}>{todayCount} รายการ · {fmtLak(todayTotal)}</span>}
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {todayOrders.length === 0 ? (
              <div style={{ padding: '16px', fontSize: 13, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>ยังไม่มีออเดอร์วันนี้</div>
            ) : (
              todayOrders.map(order => {
                const isVoid = order.status === 'void'
                const payIcon = PAY_METHODS.find(m => m.value === order.payment_method)?.icon ?? '—'
                const summary = order.items.map(i => `${i.qty}× ${i.name}${i.note ? ` (${i.note})` : ''}`).join(', ')
                return (
                  <div key={order.id} style={{ padding: '8px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)', opacity: isVoid ? 0.4 : 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 13, color: isVoid ? 'rgba(255,255,255,0.2)' : GOLD, minWidth: 40, fontVariantNumeric: 'tabular-nums' }}>{fmtQueue(order.queue_number)}</span>
                      <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', minWidth: 36 }}>{fmtTime(order.created_at_vt)}</span>
                      {order.status === 'test' && <span title="บิลทดสอบ: ไม่นับยอดขาย ไม่ตัดสต็อก" style={{ fontSize: 9, fontWeight: 700, color: '#f59e0b', border: '1px solid rgba(245,158,11,0.5)', borderRadius: 4, padding: '0 4px', flexShrink: 0 }}>TEST</span>}
                      <span style={{ flex: 1 }} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: isVoid ? 'rgba(255,255,255,0.2)' : '#fff', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtLak(order.total_lak)}</span>
                      <span style={{ fontSize: 14, flexShrink: 0 }}>{payIcon}</span>
                      {isVoid ? (
                        <span style={{ fontSize: 10, color: RED, fontWeight: 700 }}>VOID</span>
                      ) : (
                        <>
                          <ReprintButton order={order} onReprint={onReprint} onError={msg => setReprintErr(m => ({ ...m, [order.id]: msg }))} />
                          <VoidRow order={order} shopId={shopId} onVoided={onVoided} />
                        </>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: isVoid ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.6)', marginTop: 2, paddingLeft: 46, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{summary}</div>
                    {!isVoid && reprintErr[order.id] && (
                      <div role="alert" style={{ fontSize: 12, color: '#ff6b6b', marginTop: 4, paddingLeft: 46, lineHeight: 1.4 }}>พิมพ์ไม่สำเร็จ: {reprintErr[order.id]}</div>
                    )}
                    {isVoid && order.void_reason && (
                      <div style={{ fontSize: 10, color: 'rgba(255,80,80,0.45)', marginTop: 2, paddingLeft: 46 }}>{order.void_reason}</div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </>
  )
}

// ─── HeldOrdersModal ──────────────────────────────────────────────────────────

type HeldSort = 'recent' | 'oldest' | 'name'

function timeUntilExpiry(expiresAt: string): { label: string; soon: boolean } {
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (ms <= 0) return { label: 'หมดอายุ', soon: true }
  const mins = Math.floor(ms / 60000)
  const hours = Math.floor(mins / 60)
  const soon = ms < 30 * 60 * 1000
  if (hours > 0) return { label: `หมดใน ${hours}ชม. ${mins % 60}น.`, soon }
  return { label: `หมดใน ${mins} นาที`, soon }
}

function HeldOrdersModal({ heldOrders, onResume, onDelete, onClose, error, loadError }: {
  heldOrders: HeldOrder[]
  onResume: (held: HeldOrder) => Promise<boolean>
  onDelete: (id: string) => void
  onClose: () => void
  error: string | null
  loadError: string | null
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [sort,   setSort]   = useState<HeldSort>('recent')

  const filtered = useMemo(() => {
    let list = [...heldOrders]
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(h =>
        (h.customer_name ?? '').toLowerCase().includes(q) ||
        (h.table_number  ?? '').toLowerCase().includes(q) ||
        h.cart_items.some(i => i.recipe.product_name.toLowerCase().includes(q))
      )
    }
    if (sort === 'recent')  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    if (sort === 'oldest')  list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    if (sort === 'name') {
      list.sort((a, b) => {
        const na = a.customer_name ?? a.table_number ?? ''
        const nb = b.customer_name ?? b.table_number ?? ''
        return na.localeCompare(nb, 'th')
      })
    }
    return list
  }, [heldOrders, search, sort])

  return (
    <div
      ref={overlayRef}
      onClick={e => { if (e.target === overlayRef.current) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 210, backgroundColor: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div style={{ backgroundColor: '#131313', border: `1px solid ${GOLD}44`, borderRadius: 16, width: '100%', maxWidth: 500, maxHeight: '85dvh', display: 'flex', flexDirection: 'column' }}>

        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#fff' }}>
              ออเดอร์พัก
              {heldOrders.length > 0 && (
                <span style={{ marginLeft: 8, backgroundColor: `${GOLD}22`, color: GOLD, borderRadius: 999, padding: '1px 9px', fontSize: 12, fontWeight: 800 }}>
                  {heldOrders.length}
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginTop: 2 }}>แตะ “เรียกคืน” เพื่อดึงกลับมาในตะกร้า</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 22, cursor: 'pointer' }}>×</button>
        </div>

        {/* Search + Sort bar */}
        {heldOrders.length > 0 && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, display: 'flex', gap: 8 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'rgba(255,255,255,0.2)', pointerEvents: 'none' }}>🔍</span>
              <input
                value={search} onChange={e => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อ / โต๊ะ / เมนู"
                style={{ width: '100%', padding: '7px 8px 7px 30px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }}
              />
              {search && (
                <button onClick={() => setSearch('')} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(255,255,255,0.3)', fontSize: 16, cursor: 'pointer', padding: 0, lineHeight: 1 }}>×</button>
              )}
            </div>
            <select value={sort} onChange={e => setSort(e.target.value as HeldSort)}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.6)', fontSize: 12, outline: 'none', cursor: 'pointer' }}>
              <option value="recent">ล่าสุด</option>
              <option value="oldest">เก่าสุด</option>
              <option value="name">ชื่อ</option>
            </select>
          </div>
        )}

        {(error || loadError) && (
          <div role="alert" style={{ margin: '0 20px 10px', fontSize: 13, color: RED, lineHeight: 1.5 }}>
            {error ?? loadError}
          </div>
        )}
        {/* List */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {filtered.length === 0 && loadError ? null : filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 12, opacity: 0.3 }}>📋</div>
              <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.25)' }}>
                {search ? `ไม่พบ "${search}"` : 'ยังไม่มีออเดอร์ที่พักไว้'}
              </div>
            </div>
          ) : filtered.map(held => {
            const label = held.table_number
              ? `โต๊ะ ${held.table_number}${held.customer_name ? ' · ' + held.customer_name : ''}`
              : (held.customer_name ?? 'ไม่ระบุ')
            const itemCount = held.cart_items.reduce((s, i) => s + i.qty, 0)
            const expiry    = timeUntilExpiry(held.expires_at)
            const preview   = held.cart_items.slice(0, 3).map(i => `${i.qty}× ${i.recipe.product_name}`).join(', ') + (held.cart_items.length > 3 ? ` +${held.cart_items.length - 3}` : '')
            return (
              <div key={held.id} style={{ padding: '14px 18px', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</div>
                      {expiry.soon && (
                        <span style={{ flexShrink: 0, fontSize: 10, color: '#e07070', backgroundColor: 'rgba(220,80,80,0.12)', border: '1px solid rgba(220,80,80,0.2)', borderRadius: 4, padding: '1px 6px', fontWeight: 700 }}>
                          {expiry.label}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', marginBottom: 3 }}>
                      {itemCount} รายการ · {fmtLak(held.total_lak)} · พัก {fmtTimeAgo(held.created_at)}
                    </div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</div>
                    {!expiry.soon && (
                      <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.18)', marginTop: 2 }}>{expiry.label}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <button
                      onClick={async () => { if (await onResume(held)) onClose() }}
                      style={{ height: 48, padding: '0 18px', borderRadius: 10, border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = `${GOLD}24` }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = `${GOLD}14` }}
                    >
                      ↩️ เรียกคืน
                    </button>
                    <button
                      onClick={() => onDelete(held.id)}
                      style={{ width: 48, height: 48, borderRadius: 10, border: '1px solid rgba(220,80,80,0.25)', backgroundColor: 'rgba(220,80,80,0.08)', color: '#e07070', fontSize: 17, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.15)' }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.08)' }}
                      title="ลบออเดอร์"
                    >🗑️</button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ─── HoldModal ────────────────────────────────────────────────────────────────

function HoldModal({ onConfirm, onClose, saving, error }: {
  onConfirm: (tableName: string, customerName: string) => void
  onClose: () => void
  saving: boolean
  error: string | null
}) {
  const [tableName,    setTableName]    = useState('')
  const [customerName, setCustomerName] = useState('')
  const overlayRef = useRef<HTMLDivElement>(null)

  return (
    <div ref={overlayRef} onClick={e => { if (e.target === overlayRef.current) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 150, backgroundColor: 'rgba(0,0,0,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ backgroundColor: '#1a1a1a', border: `1px solid ${GOLD}44`, borderRadius: 14,
        padding: 28, width: 340, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>พักออเดอร์</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', marginTop: 2 }}>ออเดอร์จะถูกบันทึกไว้ 4 ชั่วโมง</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 22, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>หมายเลขโต๊ะ</div>
            <input value={tableName} onChange={e => setTableName(e.target.value)}
              placeholder="เช่น A1, B2" style={popupInput} autoFocus />
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>ชื่อลูกค้า</div>
            <input value={customerName} onChange={e => setCustomerName(e.target.value)}
              placeholder="(ไม่บังคับ)" style={popupInput} />
          </div>
        </div>
        {!tableName.trim() && !customerName.trim() && (
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', textAlign: 'center' }}>
            กรอกโต๊ะหรือชื่อลูกค้าอย่างน้อย 1 อย่าง
          </div>
        )}
        {error && <div role="alert" style={{ fontSize: 13, color: RED, lineHeight: 1.5 }}>{error}</div>}
        <button
          onClick={() => { if (!saving && (tableName.trim() || customerName.trim())) onConfirm(tableName.trim(), customerName.trim()) }}
          disabled={saving || (!tableName.trim() && !customerName.trim())}
          style={{ padding: '13px 0', borderRadius: 10, border: 'none',
            backgroundColor: (tableName.trim() || customerName.trim()) ? GOLD : 'rgba(255,255,255,0.08)',
            color: (tableName.trim() || customerName.trim()) ? BLACK : 'rgba(255,255,255,0.2)',
            fontWeight: 800, fontSize: 15, cursor: (tableName.trim() || customerName.trim()) ? 'pointer' : 'not-allowed',
            fontFamily: 'var(--font-heading)' }}>
          {saving ? 'กำลังบันทึก...' : 'พักออเดอร์'}
        </button>
      </div>
    </div>
  )
}

// ─── Clock Display (isolated so only this node re-renders every second) ─────

function PosClockDisplay() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const timeStr = now ? now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '--:--'
  const dateStr = now ? now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''
  return (
    <>
      <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>{dateStr}</span>
      <span style={{ color: GOLD, fontWeight: 700, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{timeStr}</span>
    </>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function POSClient() {
  const { employee: activeEmployee, ready: employeeReady, clockIn, clockOut } = useActiveEmployee()
  const [showAppMenu, setShowAppMenu] = useState(false)
  const [heldErr,     setHeldErr]     = useState<string | null>(null)
  const [heldLoadErr, setHeldLoadErr] = useState<string | null>(null)
  const [holdSaving,  setHoldSaving]  = useState(false)
  const [queueErr,    setQueueErr]    = useState<string | null>(null)
  const [queueLoadErr,  setQueueLoadErr]  = useState<string | null>(null)
  const [ordersLoadErr, setOrdersLoadErr] = useState<string | null>(null)
  const resumingRef = useRef(false)
  // A tablet left signed in overnight never shows the PIN pad again, so yesterday's shift would
  // stay open for days. Ask for the PIN again on a new day; PinPad then closes the old shift.
  useEffect(() => {
    if (!activeEmployee) return
    const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
    const check = async () => {
      if (day(new Date(activeEmployee.clockedInAt)) === day(new Date())) return
      // only when the server answers: the PIN pad needs the internet, and a shop that opens
      // without it must still be able to sell
      const { error } = await authClient.from('employee_shifts').select('id').limit(1).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (!error) clockOut()
    }
    void check()
    const timer = setInterval(check, 60000)
    return () => clearInterval(timer)
  }, [activeEmployee, clockOut])

  const canOpenAppMenu = activeEmployee?.role === 'manager' || activeEmployee?.role === 'owner'
  const appMenuBtnRef = useRef<HTMLButtonElement>(null)
  const appMenuCloseRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!canOpenAppMenu) setShowAppMenu(false) }, [canOpenAppMenu])
  useEffect(() => {
    if (showAppMenu) appMenuCloseRef.current?.focus()
  }, [showAppMenu])
  function closeAppMenu() { setShowAppMenu(false); appMenuBtnRef.current?.focus() }
  const [shopId,       setShopId]       = useState<string | null>(null)
  const [loyalty,      setLoyalty]      = useState<LoyaltySettings | null>(null)
  const [mounted,      setMounted]      = useState(false)
  const [recipes,      setRecipes]      = useState<Recipe[]>([])
  const [categories,   setCategories]   = useState<Category[]>([])
  const [loading,      setLoading]      = useState(true)
  const [menuNote,     setMenuNote]     = useState<string | null>(null)
  const menuSeq = useRef(0)
  const [cart,         setCart]         = useState<CartItem[]>([])
  const [pinnedIds,    setPinnedIds]    = useState<string[]>(() => getPinnedRecipes())
  const [confirmClear,  setConfirmClear]  = useState(false)
  const [activeL1,     setActiveL1]     = useState<string>('All')
  const [activeL2,     setActiveL2]     = useState<string | null>(null)

  const [successData,  setSuccessData]  = useState<SuccessData | null>(null)
  const [posSettings,  setPosSettings]  = useState<PosSettings>({ shop_name: '', vat_percent: 0, discount_round_step: DEFAULT_DISCOUNT_ROUND_STEP, qr_payment_number: '', shop_line: '', shop_facebook: '', shop_address: '', shop_phone: '', receipt_footer: '' })
  const [pendingRecipe, setPendingRecipe] = useState<Recipe | null>(null)
  const [extraShotPrice, setExtraShotPrice] = useState<number | null>(null)
  const [shotNote, setShotNote] = useState<string | null>(null)
  const [editingCartKey, setEditingCartKey] = useState<string | null>(null)
  const [discountPreset,      setDiscountPreset]      = useState<DiscountKey | ''>('')
  const [discountOtherAmt,    setDiscountOtherAmt]    = useState('')
  const [discountOtherReason, setDiscountOtherReason] = useState('')
  const [searchQuery,    setSearchQuery]    = useState('')
  const [queueEntries,  setQueueEntries] = useState<QueueEntry[]>([])
  const [todayOrders,   setTodayOrders]  = useState<TodayOrder[]>([])
  const [showCharge,     setShowCharge]    = useState(false)
  const [showSettings,   setShowSettings]  = useState(false)
  const [showShiftClose, setShowShiftClose] = useState(false)
  const [heldOrders,          setHeldOrders]          = useState<HeldOrder[]>([])
  const [showHoldModal,       setShowHoldModal]        = useState(false)
  const [showDrawer,          setShowDrawer]           = useState(false)
  const [showHeldModal,       setShowHeldModal]        = useState(false)
  const [showShortcuts,       setShowShortcuts]        = useState(false)
  const [showOrderSuccess,    setShowOrderSuccess]     = useState(false)
  const [printStatus,         setPrintStatus]          = useState<PrintStatus>('off')
  const [printError,          setPrintError]           = useState('')
  const [selectedCustomer,    setSelectedCustomer]     = useState<PosCustomer | null>(null)
  const [showCustomerSelector, setShowCustomerSelector] = useState(false)
  const printFnRef = useRef<(() => Promise<void>) | null>(null)
  const online = useNetworkStatus()
  const { enabled: testMode, until: testUntil, start: startTestMode, stop: stopTestMode, off: testModeOff } = useTestMode(shopId)
  const [showTestPin, setShowTestPin] = useState(false)
  const { lang } = useLang()
  const [pwaPrompt,         setPwaPrompt]         = useState<BeforeInstallPromptEvent | null>(null)
  const [printFallbackLang, setPrintFallbackLang] = useState<'lo' | 'th' | null>(null)

  useEffect(() => {
    function onPrompt(e: Event) { e.preventDefault(); setPwaPrompt(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])
  const searchInputRef = useRef<HTMLInputElement>(null)

  // The VIP % the owner saved (the database caps discounts with the same values, 070).
  // A copy is kept on the device for offline sales; without one the defaults are used, and a
  // discount the database then finds too high asks for the manager PIN as usual.
  useEffect(() => {
    if (!shopId) return
    const key = `pos_loyalty:${shopId}`
    let cached: string | null = null
    try { cached = localStorage.getItem(key) } catch { /* storage blocked */ }
    if (cached) {
      try {
        const saved = JSON.parse(cached) as LoyaltySettings
        setLoyalty(l => l ?? saved)
      } catch (e) { console.warn('[POS] saved VIP settings unreadable, using defaults until loaded:', e) }
    }
    getLoyaltySettings(shopId).then(
      data => {
        setLoyalty(data)
        try { if (data) localStorage.setItem(key, JSON.stringify(data)); else localStorage.removeItem(key) } catch { /* storage blocked */ }
      },
      (e: Error) => console.warn('[POS] VIP settings not loaded, using the saved copy or defaults:', e.message),
    )
  }, [shopId])

  // Load shopId via auth client (needed for PIN verification and checkout).
  // Offline, the last known id is used, so a POS reloaded without internet can still take sales.
  useEffect(() => {
    if (!navigator.onLine) {
      try { const cached = localStorage.getItem('pos_shop_id'); if (cached) setShopId(s => s ?? cached) } catch { /* storage blocked */ }
    }
    authClient.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      authClient.from('shop_users').select('shop_id').eq('user_id', user.id).maybeSingle()
        .then(({ data }) => {
          if (!data?.shop_id) return
          setShopId(data.shop_id as string)
          try { localStorage.setItem('pos_shop_id', data.shop_id as string) } catch { /* storage blocked */ }
        })
    })
  }, [])

  // Load cart from localStorage after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('pos_cart')
      if (saved) setCart(JSON.parse(saved) as CartItem[])
    } catch { /* ignore */ }
    setMounted(true)
    // Shop settings for receipts come from ตั้งค่าร้าน. The last good copy is kept on this device
    // so a POS that starts offline (or sells before the request returns) still prints them.
    try {
      const cached = localStorage.getItem('pos_site_settings_cache')
      if (cached) setPosSettings(s => ({ ...s, ...JSON.parse(cached) }))
    } catch { /* no cache */ }
    supabase.rpc('get_site_settings').then(({ data }) => {
      if (data) {
        const next = {
          shop_name:         (data.shop_name as string)         || '',
          vat_percent:       parseFloat((data.vat_percent as string) || '0') || 0,
          discount_round_step: parseDiscountRoundStep(data.discount_round_step),
          qr_payment_number: (data.qr_payment_number as string) || '',
          shop_line:         (data.shop_line as string)         || '',
          shop_facebook:     (data.shop_facebook as string)     || '',
          shop_address:      (data.shop_address as string)      || '',
          shop_phone:        (data.shop_phone as string)        || '',
          receipt_footer:    (data.receipt_footer as string)    || '',
        }
        setPosSettings(next)
        try { localStorage.setItem('pos_site_settings_cache', JSON.stringify(next)) } catch { /* ignore */ }
        applyShopSettingsToDevice(data as Record<string, unknown>)
      }
    })
  }, [])

  // Persist cart to localStorage
  useEffect(() => {
    if (!mounted) return
    try { localStorage.setItem('pos_cart', JSON.stringify(cart)) } catch { /* ignore */ }
  }, [cart, mounted])


  // Replay offline queue when back online or SW triggers it
  useEffect(() => {
    if (!online || !shopId) return
    let running = false
    const replay = () => {
      if (running) return
      running = true
      replayQueue(async (payload, order) => {
        const { error, status } = await authClient.rpc('checkout_order', offlineCheckoutArgs(payload, order, shopId)).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
        if (!error) return 'ok'
        // A Postgres error code means the database read the bill and refused it: sending again cannot
        // work (some refusals come back as HTTP 500, so the status is no guide). Connection, overload,
        // read-only, lock, deadlock and timeout classes are temporary. No Postgres code (gateway page, captive portal,
        // PostgREST's own PGRST errors) = try later; StuckBillsBanner shows the bill if that drags on.
        // not a refusal of the bill: the device lost its sign-in (e.g. a token refresh failed); it sends by itself once signed in again
        if (isNotShopStaff(error.message)) return 'retry'
        const code = (error as { code?: string }).code ?? ''
        const refused = /^[0-9A-Z]{5}$/.test(code) && !/^(08|25|40|53|55|57|58|XX)/.test(code) && status !== 408 && status !== 429
        return refused ? { rejected: error.message } : 'retry'
      }).catch(e => console.warn('[POS] offline queue replay failed:', e)).finally(() => { running = false; window.dispatchEvent(new Event('alan:queue-changed')) })
    }
    replay()
    // the browser may never fire an "online" event (see saveOffline), so also retry on a timer
    const timer = setInterval(replay, 15000)
    window.addEventListener('alan:replay-offline-queue', replay)
    return () => { clearInterval(timer); window.removeEventListener('alan:replay-offline-queue', replay) }
  }, [online, shopId])

  // Fetch categories
  useEffect(() => {
    supabase.from('categories').select('id, name, name_lo, parent_id, sort_order')
      .eq('is_active', true).order('sort_order')
      .then(({ data }) => setCategories((data as Category[]) ?? []))
  }, [])

  // Menu: server first (so a price change shows on the next load); the copy saved on this
  // device is used only when the server can't be reached, and the screen says so.
  const loadMenu = useCallback(async () => {
    const seq = ++menuSeq.current
    const { getCached, setCache } = await import('@/lib/menu-cache')
    const { data, error } = await supabase
      .from('recipes')
      .select('id, product_name, product_name_th, product_name_lo, category_id, price_lak, image_url, requires_customization, default_sweetness, menu_variants(id, kind, price_lak, sort_order, is_active)')
      .eq('is_active', true)
      .order('product_name')
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    if (seq !== menuSeq.current) return
    if (!error) {
      type Row = Omit<Recipe, 'category' | 'variants'> & { menu_variants: (MenuVariant & { is_active: boolean })[] | null }
      const list: Recipe[] = ((data ?? []) as Row[]).map(({ menu_variants, ...r }) => ({
        ...r, category: null,
        variants: (menu_variants ?? []).filter(v => v.is_active)
          .sort((a, b) => a.sort_order - b.sort_order || a.price_lak - b.price_lak)
          .map(({ id, kind, price_lak, sort_order }) => ({ id, kind, price_lak, sort_order })),
      }))
      setRecipes(list)
      setMenuNote(null)
      setLoading(false)
      await setCache(MENU_CACHE_KEY, list)
      return
    }
    // v2 = menu with variants (072). A device that has only the copy saved before 072 still sells
    // offline from it, at the menu price, as before.
    const saved = (await getCached<Recipe[]>(MENU_CACHE_KEY))
      ?? await getCached<Omit<Recipe, 'variants'>[]>('pos-menu').then(old => old && { ...old, data: old.data.map(r => ({ ...r, variants: [] })) })
    if (seq !== menuSeq.current) return
    if (saved) {
      setRecipes(saved.data)
      const at = new Date(saved.cachedAt).toLocaleString('th-TH', { timeZone: 'Asia/Vientiane', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      setMenuNote(`โหลดเมนูจากระบบไม่ได้ ใช้เมนูที่บันทึกไว้ในเครื่อง (${at}) ราคาอาจไม่ใช่ล่าสุด`)
    } else {
      setMenuNote(`โหลดเมนูไม่ได้ และเครื่องนี้ยังไม่มีเมนูที่บันทึกไว้: ${error.message}`)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadMenu()
    const channel = supabase.channel('recipes-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes' }, () => { void loadMenu() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_variants' }, () => { void loadMenu() })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [loadMenu])

  // Extra shot price (072): no price set = no extra shot option. The last value is kept on this
  // device so an offline POS still charges for it.
  const loadExtraShotPrice = useCallback(() => {
    let hadSaved = false
    try {
      const saved = localStorage.getItem('pos_extra_shot_price')
      if (saved !== null) { hadSaved = true; setExtraShotPrice(saved === '' ? null : Number(saved)) }
    } catch { /* storage blocked */ }
    if (!shopId) return
    supabase.from('shops').select('extra_shot_price_lak').eq('id', shopId).maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          setShotNote(hadSaved
            ? `โหลดราคา extra shot ไม่ได้ ใช้ราคาที่บันทึกไว้ในเครื่อง: ${error.message}`
            : `โหลดราคา extra shot ไม่ได้ ปุ่ม extra shot จะไม่แสดงจนกว่าจะโหลดได้: ${error.message}`)
          return
        }
        setShotNote(null)
        const price = data?.extra_shot_price_lak == null ? null : Number(data.extra_shot_price_lak)
        setExtraShotPrice(price)
        try { localStorage.setItem('pos_extra_shot_price', price == null ? '' : String(price)) } catch { /* storage blocked */ }
      })
  }, [shopId])

  useEffect(() => { loadExtraShotPrice() }, [loadExtraShotPrice])

  // Every cart line follows the menu as loaded now (also carts and held bills saved before 072)
  useEffect(() => {
    if (cart.length === 0) return
    const byId = new Map(recipes.map(r => [r.id, r]))
    setCart(prev => {
      const next = prev.map(i => refreshCartItem(i, byId.get(i.recipe.id), extraShotPrice))
      return next.some((x, n) => x !== prev[n]) ? next : prev
    })
  }, [recipes, cart, extraShotPrice])

  // L1 / L2 categories — exclude placeholder "." entries
  const l1Categories = useMemo(() => categories.filter(c => c.parent_id === null && c.name !== '.'), [categories])
  const l2Categories = useMemo(() => {
    if (activeL1 === 'All') return []
    return categories.filter(c => c.parent_id === activeL1 && c.name !== '.')
  }, [categories, activeL1])

  function selectL1(id: string) { setActiveL1(id); setActiveL2(null) }

  const filtered = useMemo(() => {
    if (activeL1 === 'All') return recipes
    if (activeL2) return recipes.filter(r => r.category_id === activeL2)
    const getFamilyIds = (parentId: string): string[] =>
      [parentId, ...categories.filter(c => c.parent_id === parentId).flatMap(c => getFamilyIds(c.id))]
    const familyIds = getFamilyIds(activeL1)
    return recipes.filter(r => r.category_id && familyIds.includes(r.category_id))
  }, [recipes, activeL1, activeL2, categories])

  const displayRecipes = useMemo(() => {
    const base = searchQuery.trim()
      ? (() => {
          const q = searchQuery.trim().toLowerCase()
          return filtered.filter(r =>
            r.product_name.toLowerCase().includes(q) ||
            (r.product_name_th ?? '').toLowerCase().includes(q) ||
            (r.product_name_lo ?? '').toLowerCase().includes(q)
          )
        })()
      : filtered
    // Pinned items float to the top (stable sort)
    if (pinnedIds.length === 0 || searchQuery.trim()) return base
    return [...base].sort((a, b) => {
      const aPin = pinnedIds.includes(a.id) ? 0 : 1
      const bPin = pinnedIds.includes(b.id) ? 0 : 1
      return aPin - bPin
    })
  }, [filtered, searchQuery, pinnedIds])

  const subtotal   = cart.reduce((s, i) => s + lineUnitPrice(i) * i.qty, 0)
  const totalItems = cart.reduce((s, i) => s + i.qty, 0)

  const baseDiscountAmt = discountPreset === 'employee' ? Math.round(subtotal * 0.15)
    : discountPreset === 'promo'   ? Math.round(subtotal * 0.10)
    : discountPreset === 'regular' ? Math.round(subtotal * 0.05)
    : discountPreset === 'other'   ? (parseInt(discountOtherAmt, 10) || 0)
    : 0
  const vipDiscountAmt = selectedCustomer ? computeVipDiscount(subtotal, selectedCustomer.vip_tier, loyalty) : 0
  const discountRoundStep = parseDiscountRoundStep(posSettings.discount_round_step)
  const discountAmt = roundedDiscount(subtotal, baseDiscountAmt + vipDiscountAmt, discountRoundStep)
  const vipPct = selectedCustomer ? getVipDiscountPct(selectedCustomer.vip_tier, loyalty) : 0
  const discountCapLak = discountCap(subtotal, vipPct)
  const discountLabel = discountPreset === 'employee' ? 'บัตรพนักงาน'
    : discountPreset === 'promo'   ? 'โปรโมชัน'
    : discountPreset === 'regular' ? 'ลูกค้าประจำ'
    : discountPreset === 'other'   ? (discountOtherReason || 'อื่นๆ')
    : vipDiscountAmt > 0 ? `VIP ${TIER_META[selectedCustomer!.vip_tier].label}`
    : ''
  const finalTotal = Math.max(subtotal - discountAmt, 0)

  // Cart actions
  function editCartItem(oldKey: string, line: PopupLine) {
    setCart(prev => {
      const item = prev.find(i => i.cartKey === oldKey)
      if (!item) return prev
      const newKey = cartKeyOf(item.recipe.id, line.variantId, line.customization)
      const fields = { customization: line.customization, variantId: line.variantId, sweetness: line.sweetness, extraShots: line.extraShots, unitPrice: line.unitPrice }
      const existing = prev.find(i => i.cartKey === newKey && i.cartKey !== oldKey)
      if (existing) {
        return prev
          .filter(i => i.cartKey !== oldKey)
          .map(i => i.cartKey === newKey ? { ...i, ...fields, qty: i.qty + line.qty } : i)
      }
      return prev.map(i => i.cartKey === oldKey ? { ...i, ...fields, cartKey: newKey, qty: line.qty } : i)
    })
  }

  const addToCartWithCustomization = useCallback((recipe: Recipe, line: PopupLine) => {
    const cartKey = cartKeyOf(recipe.id, line.variantId, line.customization)
    setCart(prev => {
      const existing = prev.find(i => i.cartKey === cartKey)
      if (existing) return prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty + line.qty } : i)
      return [...prev, {
        cartKey, recipe, qty: line.qty, customization: line.customization, variantId: line.variantId,
        sweetness: line.sweetness, extraShots: line.extraShots, unitPrice: line.unitPrice,
      }]
    })
    setPendingRecipe(null)
  }, [])

  // nothing to ask = straight into the cart; hot/iced prices always ask
  const handleMenuAdd = useCallback((recipe: Recipe) => {
    if (recipe.requires_customization === false && recipe.variants.length <= 1) {
      const v = pickVariant(recipe, '')
      addToCartWithCustomization(recipe, {
        customization: '', qty: 1, variantId: v?.id ?? null, sweetness: 'normal', extraShots: 0,
        unitPrice: v?.price_lak ?? recipe.price_lak,
      })
    } else {
      setPendingRecipe(recipe)
    }
  }, [addToCartWithCustomization])

  function incrementCartItem(cartKey: string) {
    setCart(prev => prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty + 1 } : i))
  }

  const handleMenuPin = useCallback((id: string) => {
    setPinnedIds(togglePinnedRecipe(id))
  }, [])

  function decrement(cartKey: string) {
    setCart(prev => {
      const item = prev.find(i => i.cartKey === cartKey)
      if (!item) return prev
      if (item.qty <= 1) return prev.filter(i => i.cartKey !== cartKey)
      return prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty - 1 } : i)
    })
  }


  // Charge success handler (called from ChargePopup)
  function handleChargeSuccess(
    queueNum: number, receipt: string, change: number, method: PaymentMethod,
    customer: string, table: string, discAmt: number, received: number, discReason: string,
    receiptLang: Lang = 'en', splitTransfer = 0, stockWarnings: StockWarning[] = [],
  ) {
    const cartSnapshot = [...cart]
    const data: SuccessData = {
      queue: queueNum, receipt, change, method,
      customer, table,
      discountAmt: discAmt,
      discountReason: discReason,
      received, splitTransfer,
      cartSnapshot,
      subtotal,
      finalTotal,
      receiptLang,
      isTest: testMode,
      stockWarnings,
    }
    setSuccessData(data)
    setCart([])
    setDiscountPreset('')
    setDiscountOtherAmt('')
    setDiscountOtherReason('')
    setSelectedCustomer(null)
    try { localStorage.removeItem('pos_cart') } catch { /* ignore */ }
    setShowCharge(false)
    fetchTodayQueue()
    loadTodayOrders()

    // Receipt fields come from ตั้งค่าร้าน (site_settings) only, then defaults.
    const shopName   = posSettings.shop_name || 'ALAN COFFEE & TRAVEL'
    const footerText = posSettings.receipt_footer || 'Thank you for visiting'
    const phone      = posSettings.shop_phone
    const address    = posSettings.shop_address
    const printData = {
      shopName, queue: queueNum, receipt, table, customer,
      cartSnapshot, subtotal, discountAmt: discAmt,
      discountReason: discReason, finalTotal, method,
      received, change, splitTransfer, vatPct: posSettings.vat_percent,
      footerText, phone, address,
      isTest: testMode, lang: receiptLang,
      staffName: activeEmployee?.name,
      soldAt: new Date().toISOString(),
    }

    const { didFallback } = effectivePrintLang(receiptLang)
    if (didFallback && !hasDismissedFallbackWarning()) {
      setPrintFallbackLang(receiptLang as 'lo' | 'th')
    }

    saveForReprint(printData)
    printFnRef.current = () => thermalPrint(printData)
    setShowOrderSuccess(true)
    let autoPrintOff = false
    try { autoPrintOff = localStorage.getItem('pos_auto_print') === 'false' } catch { /* storage blocked: print */ }
    if (autoPrintOff) { setPrintStatus('off'); return }
    runPrint()
  }

  // Prints the current receipt and records the result for the success screen
  // and the settings panel's "last print" line.
  async function runPrint() {
    const print = printFnRef.current
    if (!print) return
    setPrintStatus('printing')
    setPrintError('')
    const record = (info: object) => { try { localStorage.setItem('pos_last_print_info', JSON.stringify({ time: new Date().toISOString(), ...info })) } catch { /* ignore */ } }
    try {
      await print()
      record({ result: 'success' })
      setPrintStatus('sent')
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error('[POS] receipt print failed:', e)
      record({ result: 'error', error: msg })
      setPrintError(msg)
      setPrintStatus('error')
    }
  }

  function dismissOrderSuccess() {
    setShowOrderSuccess(false)
    setSuccessData(null)
    printFnRef.current = null
  }

  async function reprintOrder(order: TodayOrder) {
    const saved = getSavedReceipt(order.queue_number, order.total_lak)
    if (!saved) throw new Error('ไม่พบใบเสร็จของบิลนี้ในเครื่องนี้ (ขายจากเครื่องอื่น, ขายตอนออฟไลน์ หรือขายก่อนอัปเดตระบบ)')
    await thermalPrint(saved)
  }

  // ── Queue ─────────────────────────────────────────────────────────────────
  const fetchTodayQueue = useCallback(async () => {
    const { data, error } = await authClient.rpc('get_today_pos_queue')
    if (error) { setQueueLoadErr(`โหลดคิวไม่ได้: ${queueErrText(error)}`); return }
    setQueueLoadErr(null)
    // ready bills wait for "ลูกค้ารับแล้ว"; keep them below the ones still to make
    const rows = (data as QueueEntry[]) ?? []
    setQueueEntries([...rows.filter(e => e.queue_status !== 'ready'), ...rows.filter(e => e.queue_status === 'ready')])
  }, [])

  const loadTodayOrders = useCallback(async () => {
    const { data, error } = await authClient.rpc('get_today_orders')
    if (error) { setOrdersLoadErr(`โหลดออเดอร์วันนี้ไม่ได้: ${queueErrText(error)}`); return }
    setOrdersLoadErr(null)
    setTodayOrders((data as TodayOrder[]) ?? [])
  }, [])

  // held bills need the shop account signed in on this device (076), not the public key
  const loadHeldOrders = useCallback(async () => {
    const { data, error } = await authClient
      .from('held_orders')
      .select('*')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
    if (error) { setHeldLoadErr(`โหลดรายการบิลพักไม่ได้: ${heldErrText(error)}`); return }
    setHeldLoadErr(null)
    setHeldOrders((data as HeldOrder[]) ?? [])
  }, [])

  async function holdCart(tableName: string, customerName: string) {
    if (cart.length === 0 || holdSaving) return
    setHoldSaving(true)
    setHeldErr(null)
    const { error } = await authClient.from('held_orders').insert({
      table_number:  tableName  || null,
      customer_name: customerName || null,
      cart_items:    cart,
      total_lak:     finalTotal,
      expires_at:    new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
    })
    setHoldSaving(false)
    if (error) { setHeldErr(`พักบิลไม่สำเร็จ ตะกร้ายังอยู่: ${heldErrText(error)}`); return }
    setCart([])
    setDiscountPreset('')
    setDiscountOtherAmt('')
    setDiscountOtherReason('')
    setShowHoldModal(false)
    loadHeldOrders()
  }

  // Delete first and fill the cart only after, so two tablets can't both resume (and sell) one bill.
  // A ref, not state: a second tap before the first finishes must see the lock at once.
  async function resumeHeld(held: HeldOrder): Promise<boolean> {
    if (resumingRef.current) return false
    if (cart.length > 0) { setHeldErr('ตะกร้ายังมีรายการ พักหรือคิดเงินบิลปัจจุบันก่อน แล้วค่อยเรียกคืน'); return false }
    resumingRef.current = true
    setHeldErr(null)
    try {
      const { data, error } = await authClient.from('held_orders').delete().eq('id', held.id).select('id')
      if (error) { setHeldErr(`เรียกคืนบิลไม่สำเร็จ: ${heldErrText(error)}`); return false }
      loadHeldOrders()
      // RLS refuses a delete by removing 0 rows (a viewer account), not with an error
      if (!data?.length) { setHeldErr('เรียกคืนไม่ได้: บิลนี้ถูกเรียกคืน/ลบไปแล้ว หรือบัญชีบนเครื่องนี้ไม่มีสิทธิ์'); return false }
      setCart(held.cart_items)
      return true
    } finally {
      resumingRef.current = false
    }
  }

  async function deleteHeld(id: string) {
    setHeldErr(null)
    const { data, error } = await authClient.from('held_orders').delete().eq('id', id).select('id')
    if (error) setHeldErr(`ลบบิลพักไม่สำเร็จ: ${heldErrText(error)}`)
    else if (!data?.length) setHeldErr('ลบไม่ได้: บิลนี้ถูกเรียกคืน/ลบไปแล้ว หรือบัญชีบนเครื่องนี้ไม่มีสิทธิ์')
    loadHeldOrders()
  }

  useEffect(() => { fetchTodayQueue(); loadTodayOrders(); loadHeldOrders() }, [fetchTodayQueue, loadTodayOrders, loadHeldOrders])

  useEffect(() => {
    const ch = authClient
      .channel('pos-queue')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, () => { fetchTodayQueue(); loadTodayOrders() })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, () => { fetchTodayQueue(); loadTodayOrders() })
      .subscribe()
    return () => { authClient.removeChannel(ch) }
  }, [fetchTodayQueue, loadTodayOrders])

  async function updateQueueStatus(orderId: string, status: QueueAction) {
    const { error } = await authClient.rpc('update_queue_status', { p_order_id: orderId, p_status: status })
    setQueueErr(error ? `เปลี่ยนสถานะคิวไม่สำเร็จ: ${queueErrText(error)}` : null)
    fetchTodayQueue()
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (showAppMenu) { if (e.key === 'Escape') setShowAppMenu(false); return }
      if (document.querySelector('[data-stuck-bills-dialog]')) return
      const tag = (e.target as HTMLElement).tagName
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

      if (e.ctrlKey && e.key === 'p') {
        e.preventDefault()
        if (cart.length > 0 && !showCharge && !showOrderSuccess)
          setShowCharge(true)
        return
      }
      if (e.ctrlKey && e.key === 'h') {
        e.preventDefault()
        if (cart.length > 0 && !showHoldModal) setShowHoldModal(true)
        return
      }
      if (e.ctrlKey && e.key === 'l') {
        e.preventDefault()
        setShowHeldModal(true)
        return
      }
      if (e.key === 'Escape') {
        if (showShortcuts)        { setShowShortcuts(false);        return }
        if (showCustomerSelector) { setShowCustomerSelector(false); return }
        if (showCharge)           { setShowCharge(false);           return }
        if (showHeldModal)        { setShowHeldModal(false); setHeldErr(null); return }
        if (showHoldModal)        { setShowHoldModal(false); setHeldErr(null); return }
        if (showSettings)         { setShowSettings(false);         return }
        if (showDrawer)           { setShowDrawer(false); setQueueErr(null); return }
        return
      }
      if ((e.key === 'F1') || (e.key === '?' && !isInput)) {
        e.preventDefault()
        setShowShortcuts(v => !v)
        return
      }
      if (e.key === '/' && !isInput) {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }

      // Solo-operator shortcuts (no modifier, no input focus, no popup open)
      const noPopup = !showCharge && !showOrderSuccess
        && !showHeldModal && !showHoldModal && !showSettings && !showCustomerSelector
      if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && noPopup) {
        // Space → open payment
        if (e.key === ' ' && cart.length > 0) {
          e.preventDefault()
          setShowCharge(true)
          return
        }
        // @ → open customer selector
        if (e.key === '@') {
          e.preventDefault()
          setShowCustomerSelector(true)
          return
        }
        // 1-9 → add Nth visible recipe to cart
        if (/^[1-9]$/.test(e.key)) {
          e.preventDefault()
          const idx = Number(e.key) - 1
          const recipe = displayRecipes[idx]
          if (recipe) handleMenuAdd(recipe)
          return
        }
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [cart.length, showCharge, showHeldModal, showHoldModal, showSettings, showDrawer, showShortcuts, showOrderSuccess, showCustomerSelector, displayRecipes, showAppMenu, handleMenuAdd])

  const cartPayload = cart.map(item => ({
    recipe_id:      item.recipe.id,
    variant_id:     item.variantId ?? null,
    qty:            item.qty,
    unit_price_lak: lineUnitPrice(item),
    customization:  item.customization || null,
    sweetness:      item.sweetness ?? sweetnessCode(item.customization),
    extra_shots:    item.extraShots ?? 0,
    name:           item.recipe.product_name,
  }))

  const todayTotal  = todayOrders.filter(o => o.status === 'paid').reduce((s, o) => s + o.total_lak, 0)
  const todayCount  = todayOrders.filter(o => o.status === 'paid').length

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100dvh',
      backgroundColor: BLACK, color: '#fff',
      fontFamily: 'var(--font-body, Inter, sans-serif)', overflow: 'hidden',
    }}>

      {/* Popups */}
      {pendingRecipe && (
        <CustomPopup recipe={pendingRecipe} shotPrice={extraShotPrice}
          onConfirm={line => addToCartWithCustomization(pendingRecipe, line)}
          onClose={() => setPendingRecipe(null)} />
      )}

      {editingCartKey && (() => {
        const editItem = cart.find(i => i.cartKey === editingCartKey)
        if (!editItem) return null
        return (
          <CustomPopup recipe={editItem.recipe} shotPrice={extraShotPrice}
            initialCustomization={editItem.customization}
            initialQty={editItem.qty}
            initialVariantId={editItem.variantId}
            initialShots={editItem.extraShots}
            onConfirm={line => { editCartItem(editingCartKey, line); setEditingCartKey(null) }}
            onClose={() => setEditingCartKey(null)} />
        )
      })()}

      {showCharge && (
        <ChargePopup subtotal={subtotal} cartPayload={cartPayload}
          discount={String(discountAmt)} discountReason={discountLabel}
          discountCapLak={discountCapLak} vipPct={vipPct}
          activeEmployeeId={activeEmployee?.id ?? null}
          shopId={shopId}
          selectedCustomer={selectedCustomer}
          isTestMode={testMode}
          onTestModeOff={testModeOff}
          defaultLang={lang}
          onSuccess={handleChargeSuccess} onClose={() => setShowCharge(false)} />
      )}

      {showSettings && <SettingsPopup onClose={() => setShowSettings(false)} shop={{
        shopName: posSettings.shop_name, footerText: posSettings.receipt_footer,
        phone: posSettings.shop_phone, address: posSettings.shop_address,
      }} />}
      {showCustomerSelector && (
        <CustomerSelector
          shopId={shopId}
          onSelect={c => { setSelectedCustomer(c); setShowCustomerSelector(false) }}
          onClose={() => setShowCustomerSelector(false)}
        />
      )}
      {showHoldModal && (
        <HoldModal onConfirm={(t, c) => holdCart(t, c)} onClose={() => { setShowHoldModal(false); setHeldErr(null) }} saving={holdSaving} error={heldErr} />
      )}
      {showHeldModal && (
        <HeldOrdersModal
          heldOrders={heldOrders}
          onResume={resumeHeld}
          onDelete={deleteHeld}
          onClose={() => { setShowHeldModal(false); setHeldErr(null) }}
          error={heldErr}
          loadError={heldLoadErr}
        />
      )}
      <OrdersDrawer
        open={showDrawer}
        onClose={() => { setShowDrawer(false); setQueueErr(null) }}
        queueEntries={queueEntries}
        todayOrders={todayOrders}
        todayTotal={todayTotal}
        todayCount={todayCount}
        shopId={shopId}
        onUpdateQueue={updateQueueStatus}
        queueError={queueErr}
        loadErrors={[queueLoadErr, ordersLoadErr].filter((m): m is string => m !== null)}
        onVoided={() => { fetchTodayQueue(); loadTodayOrders() }}
        onReprint={reprintOrder}
      />
      {showShiftClose && <CashDrawer shopId={shopId} onClose={() => setShowShiftClose(false)} />}
      {showShortcuts && <KeyboardShortcuts onClose={() => setShowShortcuts(false)} />}
      {showAppMenu && canOpenAppMenu && (
        <div onClick={closeAppMenu} style={{ position: 'fixed', inset: 0, zIndex: 400, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <div role="dialog" aria-modal="true" aria-label="เมนูหลัก" onClick={e => e.stopPropagation()} style={{
            position: 'absolute', top: 0, bottom: 0, left: 0, width: 260, maxWidth: '85vw',
            backgroundColor: '#111', borderRight: '1px solid rgba(255,255,255,0.08)', overflowY: 'auto', padding: '16px 0 24px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px 12px' }}>
              <span style={{ fontWeight: 800, fontSize: 15, color: '#fff' }}>ALAN <span style={{ color: GOLD, fontSize: 11, letterSpacing: '2.5px' }}>CAFE OS</span></span>
              <button ref={appMenuCloseRef} onClick={closeAppMenu} aria-label="ปิดเมนู" style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            <AppNav />
          </div>
        </div>
      )}

      {/* ── Order success celebration ── */}
      {showOrderSuccess && successData && (
        <OrderSuccess
          queue={successData.queue}
          total={successData.finalTotal}
          change={successData.change}
          splitParts={successData.method === 'split' ? { cash: successData.received, transfer: successData.splitTransfer } : undefined}
          onDismiss={dismissOrderSuccess}
          printStatus={printStatus}
          printError={printError}
          onRetryPrint={runPrint}
          stockWarnings={successData.stockWarnings}
        />
      )}

      {/* ── PIN PAD OVERLAY — shown when no employee is clocked in */}
      {mounted && employeeReady && !activeEmployee && shopId && (
        <PinPad shopId={shopId} onClockIn={clockIn} />
      )}

      {/* ── TOP BAR */}
      <header style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', height: 56,
        backgroundColor: '#111', borderBottom: '1px solid rgba(255,255,255,0.08)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {canOpenAppMenu && (
            <button ref={appMenuBtnRef} onClick={() => setShowAppMenu(true)} aria-label="เมนูหลัก" title="เมนูหลัก" aria-haspopup="dialog" aria-expanded={showAppMenu} style={{
              width: 34, height: 34, borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 16, cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>☰</button>
          )}
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 17, color: '#fff', letterSpacing: '-0.5px' }}>ALAN</span>
          <span style={{ width: 4, height: 4, borderRadius: '50%', backgroundColor: GOLD }} />
          <span style={{ color: 'rgba(255,255,255,0.35)', fontSize: 11, letterSpacing: '2.5px', textTransform: 'uppercase' }}>Cafe OS</span>
          <span style={{ color: 'rgba(255,255,255,0.2)', fontSize: 11 }}>·</span>
          <PosClockDisplay />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SyncStatus />
          <button onClick={() => setShowHeldModal(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '0 14px', height: 36, borderRadius: 8,
            border: `1px solid ${heldOrders.length > 0 ? GOLD + '55' : 'rgba(255,255,255,0.1)'}`,
            backgroundColor: heldOrders.length > 0 ? `${GOLD}15` : 'rgba(255,255,255,0.04)',
            color: heldOrders.length > 0 ? GOLD : 'rgba(255,255,255,0.35)',
            fontSize: 13, fontWeight: 700, cursor: 'pointer',
          }}>
            📋 พัก
            {heldOrders.length > 0 && (
              <span style={{ backgroundColor: GOLD, color: BLACK, borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 800 }}>
                {heldOrders.length}
              </span>
            )}
          </button>
          <button onClick={() => setShowDrawer(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '0 14px', height: 36, borderRadius: 8,
            border: `1px solid ${queueEntries.length > 0 ? GOLD + '44' : 'rgba(255,255,255,0.1)'}`,
            backgroundColor: 'rgba(255,255,255,0.04)',
            color: queueEntries.length > 0 ? GOLD : 'rgba(255,255,255,0.4)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer',
          }}>
            คิว & ออเดอร์
            {(queueEntries.length > 0 || todayCount > 0) && (
              <span style={{ backgroundColor: `${GOLD}22`, color: GOLD, borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 800 }}>
                {queueEntries.length > 0 ? queueEntries.length : todayCount}
              </span>
            )}
          </button>
          {activeEmployee && (
            <ActiveEmployeeBadge employee={activeEmployee} onClockOut={clockOut} />
          )}
          <button onClick={() => setShowShiftClose(true)} style={{
            padding: '0 14px', height: 36, borderRadius: 8, border: `1px solid ${GOLD}44`,
            backgroundColor: `${GOLD}10`, color: GOLD, fontSize: 12, fontWeight: 700, cursor: 'pointer',
          }}>เปิด/ปิดกะ</button>
          <button
            onClick={() => { if (testMode) void stopTestMode(); else setShowTestPin(true) }}
            title={testMode ? 'ปิดโหมดทดสอบ' : 'เปิดโหมดทดสอบ'}
            style={{
              padding: '0 12px', height: 36, borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer',
              border: testMode ? '1px solid rgba(245,158,11,0.5)' : '1px solid rgba(255,255,255,0.1)',
              backgroundColor: testMode ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.04)',
              color: testMode ? '#f59e0b' : 'rgba(255,255,255,0.35)',
            }}
          >🧪 TEST</button>
          <LanguageSwitcher />
          {pwaPrompt && (
            <button
              onClick={async () => {
                await pwaPrompt.prompt()
                const { outcome } = await pwaPrompt.userChoice
                if (outcome === 'accepted') setPwaPrompt(null)
              }}
              title="Install as app — pin to taskbar and start faster"
              style={{
                padding: '0 12px', height: 36, borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer',
                border: `1px solid ${GOLD}44`,
                backgroundColor: `${GOLD}10`, color: GOLD,
              }}
            >📌 Install App</button>
          )}
          <button onClick={() => setShowSettings(true)} style={{
            width: 36, height: 36, borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)',
            backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.5)',
            fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>⚙️</button>
        </div>
      </header>

      {/* ── TEST MODE BANNER */}
      {testMode && <TestModeBanner until={testUntil} onDisable={() => void stopTestMode()} />}
      {showTestPin && <TestModePinDialog onStart={startTestMode} onClose={() => setShowTestPin(false)} />}

      <StuckBillsBanner shopId={shopId} />

      {/* ── PRINT LANGUAGE FALLBACK TOAST */}
      {printFallbackLang && (
        <PrintFallbackToast
          lang={printFallbackLang}
          onDismiss={() => setPrintFallbackLang(null)}
          onDismissAlways={() => { dismissFallbackWarning(); setPrintFallbackLang(null) }}
        />
      )}

      {/* ── MAIN SPLIT 60/40 */}
      <div style={{ display: 'grid', gridTemplateColumns: '65% 35%', flex: 1, overflow: 'hidden', minHeight: 0 }}>

        {/* ── LEFT 60%: MENU */}
        <div style={{ display: 'flex', flexDirection: 'column', borderRight: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>

          {menuNote && (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', backgroundColor: 'rgba(245,158,11,0.08)', borderBottom: '1px solid rgba(245,158,11,0.35)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5, flexShrink: 0 }}>
              <span style={{ flex: 1 }}>{menuNote}</span>
              <button onClick={() => { void loadMenu() }} style={{ padding: '4px 12px', borderRadius: 6, border: '1px solid rgba(245,158,11,0.5)', background: 'none', color: '#f59e0b', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>
                ลองใหม่
              </button>
            </div>
          )}
          {shotNote && (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', backgroundColor: 'rgba(245,158,11,0.08)', borderBottom: '1px solid rgba(245,158,11,0.35)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5, flexShrink: 0 }}>
              <span style={{ flex: 1 }}>{shotNote}</span>
              <button onClick={loadExtraShotPrice} style={{ padding: '4px 12px', borderRadius: 6, border: '1px solid rgba(245,158,11,0.5)', background: 'none', color: '#f59e0b', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>
                ลองใหม่
              </button>
            </div>
          )}
          {/* Search */}
          <div style={{ padding: '10px 16px', backgroundColor: '#111', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, position: 'relative' }}>
            <span style={{ position: 'absolute', left: 28, top: '50%', transform: 'translateY(-50%)', fontSize: 14, color: 'rgba(255,255,255,0.25)', pointerEvents: 'none' }}>🔍</span>
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="ค้นหาเมนู... (กด /)"
              aria-label="ค้นหาเมนู"
              style={{
                width: '100%', padding: '9px 36px', borderRadius: 10,
                border: `1px solid ${searchQuery ? GOLD + '44' : 'rgba(255,255,255,0.08)'}`,
                backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff',
                fontSize: 14, outline: 'none', boxSizing: 'border-box' as const,
              }}
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} style={{
                position: 'absolute', right: 24, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)',
                fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: 0,
              }}>×</button>
            )}
          </div>

          {/* L1 pills */}
          <div style={{
            display: 'flex', gap: 8, padding: '10px 16px', backgroundColor: '#111',
            borderBottom: l2Categories.length > 0 ? 'none' : '1px solid rgba(255,255,255,0.06)',
            flexShrink: 0, overflowX: 'auto',
          }}>
            <button onClick={() => selectL1('All')} style={{
              padding: '0 18px', height: 40, borderRadius: 999, border: 'none', flexShrink: 0,
              backgroundColor: activeL1 === 'All' ? GOLD : 'rgba(255,255,255,0.07)',
              color: activeL1 === 'All' ? BLACK : 'rgba(255,255,255,0.5)',
              fontWeight: activeL1 === 'All' ? 700 : 500, fontSize: 13, cursor: 'pointer',
            }}>All</button>
            {l1Categories.map(cat => (
              <button key={cat.id} onClick={() => selectL1(cat.id)} style={{
                padding: '0 18px', height: 40, borderRadius: 999, border: 'none', flexShrink: 0,
                backgroundColor: activeL1 === cat.id ? GOLD : 'rgba(255,255,255,0.07)',
                color: activeL1 === cat.id ? BLACK : 'rgba(255,255,255,0.5)',
                fontWeight: activeL1 === cat.id ? 700 : 500, fontSize: 13, cursor: 'pointer',
              }}>{cat.name}</button>
            ))}
          </div>

          {/* L2 pills */}
          {l2Categories.length > 0 && (
            <div style={{
              display: 'flex', gap: 6, padding: '6px 16px 8px', backgroundColor: '#111',
              borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, overflowX: 'auto',
            }}>
              {l2Categories.map(cat => (
                <button key={cat.id} onClick={() => setActiveL2(activeL2 === cat.id ? null : cat.id)} style={{
                  padding: '0 14px', height: 36, borderRadius: 999, flexShrink: 0,
                  border: `1px solid ${activeL2 === cat.id ? GOLD : 'rgba(255,255,255,0.12)'}`,
                  backgroundColor: activeL2 === cat.id ? `${GOLD}22` : 'transparent',
                  color: activeL2 === cat.id ? GOLD : 'rgba(255,255,255,0.45)',
                  fontWeight: activeL2 === cat.id ? 700 : 500, fontSize: 12, cursor: 'pointer',
                }}>{cat.name}</button>
              ))}
            </div>
          )}

          {/* Recipe grid */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16 }}>
            {loading ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 12 }}>
                {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 108, borderRadius: 8 }} />)}
              </div>
            ) : displayRecipes.length === 0 ? (
              <div style={{ textAlign: 'center', paddingTop: 80, color: 'rgba(255,255,255,0.25)', fontSize: 14 }}>
                {searchQuery ? `ไม่พบ "${searchQuery}"` : 'No items in this category'}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 12 }}>
                {displayRecipes.map((recipe, idx) => (
                  <MenuCard
                    key={recipe.id}
                    recipe={recipe}
                    lang={lang}
                    pinned={pinnedIds.includes(recipe.id)}
                    shortcutKey={idx < 9 ? idx + 1 : null}
                    onAdd={handleMenuAdd}
                    onPin={handleMenuPin}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT: CART + PAYMENT */}
        <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: '#111', overflow: 'hidden', minWidth: 0 }}>

          {/* Cart header */}
          <div style={{ padding: '14px 16px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 12, letterSpacing: '1.5px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>ออเดอร์</span>
              {mounted && totalItems > 0 && (
                <span style={{
                  backgroundColor: `${GOLD}22`, color: GOLD,
                  borderRadius: 999, padding: '1px 9px', fontSize: 12, fontWeight: 800,
                }}>{totalItems}</span>
              )}
            </div>
            {mounted && cart.length > 0 && !showOrderSuccess && (
              confirmClear ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>ล้างทั้งหมด?</span>
                  <button onClick={() => { setCart([]); setConfirmClear(false) }}
                    style={{ padding: '2px 8px', borderRadius: 4, border: 'none', backgroundColor: RED, color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>ยืนยัน</button>
                  <button onClick={() => setConfirmClear(false)}
                    style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.12)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.4)', fontSize: 11, cursor: 'pointer' }}>ยกเลิก</button>
                </div>
              ) : (
                <button onClick={() => setConfirmClear(true)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.2)', fontSize: 11, cursor: 'pointer' }}>ล้าง</button>
              )
            )}
          </div>

          {/* Customer selector */}
          <div style={{ padding: '0 12px 8px' }}>
            {selectedCustomer ? (
              <SelectedCustomerChip
                customer={selectedCustomer}
                onRemove={() => setSelectedCustomer(null)}
                onClick={() => setShowCustomerSelector(true)}
              />
            ) : (
              <button
                onClick={() => setShowCustomerSelector(true)}
                style={{
                  width: '100%', padding: '8px 12px', borderRadius: 10,
                  border: '1px dashed rgba(255,255,255,0.15)',
                  backgroundColor: 'transparent', color: 'rgba(255,255,255,0.35)',
                  fontSize: 12, cursor: 'pointer', textAlign: 'left',
                  transition: 'all 0.12s',
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(201,168,76,0.4)'; e.currentTarget.style.color = '#c9a84c' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)'; e.currentTarget.style.color = 'rgba(255,255,255,0.35)' }}
              >
                👤 เลือกลูกค้า
              </button>
            )}
          </div>

          {/* Cart items — card-based design */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!mounted || cart.length === 0 ? (
              <EmptyCartState />
            ) : (
              cart.map(item => (
                <CartItemCard
                  key={item.cartKey}
                  item={item}
                  onDecrement={() => decrement(item.cartKey)}
                  onIncrement={() => incrementCartItem(item.cartKey)}
                  onEdit={() => setEditingCartKey(item.cartKey)}
                  onDelete={() => setCart(prev => prev.filter(i => i.cartKey !== item.cartKey))}
                />
              ))
            )}
          </div>

          {/* Cart footer */}
          <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
              <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, letterSpacing: '1px', textTransform: 'uppercase' }}>รวม</span>
              <span style={{ fontSize: 22, fontWeight: 800, color: mounted && discountAmt > 0 ? 'rgba(255,255,255,0.3)' : '#fff', fontVariantNumeric: 'tabular-nums', textDecoration: mounted && discountAmt > 0 ? 'line-through' : 'none' }}>
                {mounted ? fmtLak(subtotal) : '0 LAK'}
              </span>
            </div>
            {/* Discount preset pills — hidden when cart is empty */}
            {cart.length > 0 && <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 6 }}>ส่วนลด</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {DISCOUNT_PRESETS.map(p => (
                  <button key={p.key} onClick={() => setDiscountPreset(discountPreset === p.key ? '' : p.key as DiscountKey)} style={{
                    padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: `1px solid ${discountPreset === p.key ? GOLD : 'rgba(255,255,255,0.12)'}`,
                    backgroundColor: discountPreset === p.key ? `${GOLD}22` : 'transparent',
                    color: discountPreset === p.key ? GOLD : 'rgba(255,255,255,0.4)',
                  }}>
                    {p.label}{p.pct > 0 ? ` ${p.pct}%` : ''}
                  </button>
                ))}
              </div>
              {discountPreset === 'other' && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <MoneyInput value={discountOtherAmt} onChange={v => setDiscountOtherAmt(v)}
                    style={{ flex: 1, padding: '6px 10px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }}
                    placeholder="จำนวนเงิน" />
                  <input value={discountOtherReason} onChange={e => setDiscountOtherReason(e.target.value)}
                    style={{ flex: 2, padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.5)', fontSize: 12, outline: 'none', boxSizing: 'border-box' as const }}
                    placeholder="เหตุผล..." />
                </div>
              )}
            </div>}
            {mounted && discountAmt > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
                <span style={{ fontSize: 11, color: GOLD, letterSpacing: '1px', textTransform: 'uppercase' }}>ยอดสุทธิ</span>
                <span style={{ fontSize: 22, fontWeight: 800, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>{fmtLak(finalTotal)}</span>
              </div>
            )}
            {mounted && discountAmt > 0 && (
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', textAlign: 'right', marginTop: -6, marginBottom: 10 }}>
                ส่วนลดรวม −{fmtLak(discountAmt)}
                {discountAmt !== Math.min(baseDiscountAmt + vipDiscountAmt, subtotal) && ` · ปัดยอดลงหลัก ${discountRoundStep.toLocaleString('en-US')}`}
                {discountAmt > discountCapLak && <div style={{ color: '#ffb36b', marginTop: 2 }}>เกินเพดาน {fmtLak(discountCapLak)} · ต้องใช้ PIN ผู้จัดการตอนคิดเงิน</div>}
              </div>
            )}
            {mounted && cart.length > 0 && (() => {
              const sec = formatSecondary(finalTotal)
              return sec ? (
                <div style={{ textAlign: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.5px' }}>{sec}</span>
                </div>
              ) : null
            })()}
            <button
              onClick={() => mounted && cart.length > 0 && setShowHoldModal(true)}
              disabled={!mounted || cart.length === 0}
              style={{
                width: '100%', padding: '12px 0', borderRadius: 10, marginBottom: 8,
                border: `1px solid ${mounted && cart.length > 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'}`,
                backgroundColor: 'transparent',
                color: mounted && cart.length > 0 ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.15)',
                fontWeight: 600, fontSize: 14, cursor: mounted && cart.length > 0 ? 'pointer' : 'not-allowed',
              }}
            >📋 พักออเดอร์</button>
            <button
              onClick={() => mounted && cart.length > 0 && setShowCharge(true)}
              disabled={!mounted || cart.length === 0}
              style={{
                width: '100%', height: 56, borderRadius: 12, border: 'none',
                backgroundColor: mounted && cart.length > 0 ? GOLD : 'rgba(255,255,255,0.06)',
                color: mounted && cart.length > 0 ? BLACK : 'rgba(255,255,255,0.18)',
                fontWeight: 800, fontSize: 16, letterSpacing: '0.5px',
                cursor: mounted && cart.length > 0 ? 'pointer' : 'not-allowed',
                fontFamily: 'var(--font-heading)', transition: 'all 0.2s',
                boxShadow: mounted && cart.length > 0 ? `0 0 24px ${GOLD}40` : 'none',
              }}
            >
              {mounted && cart.length > 0 ? `ชำระเงิน ${fmtLak(finalTotal)}` : 'ยังไม่มีรายการ'}
            </button>
          </div>
        </div>
      </div>

      {/* ── Keyboard shortcuts help button ── */}
      <button
        onClick={() => setShowShortcuts(true)}
        title="Keyboard shortcuts (F1)"
        aria-label="Keyboard shortcuts"
        style={{
          position: 'fixed', bottom: 16, left: 16, zIndex: 100,
          width: 36, height: 36, borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.1)',
          backgroundColor: 'rgba(255,255,255,0.04)',
          color: 'rgba(255,255,255,0.3)', fontSize: 16, fontWeight: 700,
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.15s', fontFamily: 'monospace',
        }}
        onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(201,168,76,0.12)'; e.currentTarget.style.color = GOLD; e.currentTarget.style.borderColor = `rgba(201,168,76,0.3)` }}
        onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'rgba(255,255,255,0.3)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)' }}
      >?</button>
    </div>
  )
}

// ─── Menu Card ────────────────────────────────────────────────────────────────

const MenuCard = React.memo(function MenuCard({ recipe, lang, pinned, shortcutKey, onAdd, onPin }: {
  recipe: Recipe; lang: Lang; pinned?: boolean; shortcutKey?: number | null
  onAdd: (recipe: Recipe) => void; onPin?: (id: string) => void
}) {
  const [hovered, setHovered] = useState(false)
  const displayName = getMenuName(recipe, lang)
  const altName = lang !== 'en' ? recipe.product_name : (recipe.product_name_lo ?? null)
  return (
    <div style={{ position: 'relative' }}>
      <button onClick={() => onAdd(recipe)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} style={{
        backgroundColor: hovered ? '#1e1b13' : (pinned ? '#1b1800' : '#1a1a1a'),
        border: `1px solid ${hovered ? GOLD : pinned ? `${GOLD}55` : 'rgba(255,255,255,0.08)'}`,
        borderRadius: 8, padding: recipe.image_url ? '0' : '14px 12px', textAlign: 'left',
        cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 0,
        transition: 'all 0.15s', width: '100%', overflow: 'hidden',
      }}>
        {recipe.image_url && (
          <div style={{ width: '100%', height: 80, overflow: 'hidden', flexShrink: 0 }}>
            <img src={recipe.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </div>
        )}
        <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>
          {recipe.category && (
            <span style={{ fontSize: 10, color: GOLD, letterSpacing: '1.5px', textTransform: 'uppercase', fontWeight: 600 }}>{recipe.category}</span>
          )}
          <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', lineHeight: 1.3, fontFamily: 'var(--font-heading)' }}>{displayName}</span>
          {altName && altName !== displayName && (
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', lineHeight: 1.2 }}>{altName}</span>
          )}
          <span style={{ fontSize: 15, fontWeight: 800, color: GOLD, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {recipe.variants.length > 1 && <span style={{ fontSize: 11, fontWeight: 500, marginRight: 4, opacity: 0.75 }}>เริ่มต้น</span>}
            {recipe.price_lak.toLocaleString('en-US')}
            <span style={{ fontSize: 11, fontWeight: 500, marginLeft: 3, opacity: 0.75 }}>LAK</span>
          </span>
        </div>
      </button>

      {/* Keyboard shortcut badge */}
      {shortcutKey && (
        <span style={{
          position: 'absolute', top: 5, left: 5,
          backgroundColor: 'rgba(0,0,0,0.7)', color: 'rgba(255,255,255,0.5)',
          fontSize: 9, fontWeight: 700, fontFamily: 'monospace',
          padding: '1px 5px', borderRadius: 4, pointerEvents: 'none',
          border: '1px solid rgba(255,255,255,0.12)',
        }}>{shortcutKey}</span>
      )}

      {/* Pin toggle */}
      {onPin && (
        <button
          onClick={e => { e.stopPropagation(); onPin(recipe.id) }}
          title={pinned ? 'Unpin' : 'Pin to top'}
          style={{
            position: 'absolute', top: 4, right: 4,
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: 13, lineHeight: 1, padding: 3,
            opacity: pinned ? 1 : 0,
            transition: 'opacity 0.15s',
          }}
          onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
          onMouseLeave={e => (e.currentTarget.style.opacity = pinned ? '1' : '0')}
          className="menu-pin-btn"
        >
          {pinned ? '⭐' : '☆'}
        </button>
      )}
    </div>
  )
})

// ─── Print Language Fallback Toast ────────────────────────────────────────────

const FALLBACK_MSG: Record<'lo' | 'th', string> = {
  lo: 'เครื่องพิมพ์ไม่รองรับภาษาลาว — พิมพ์เป็นอังกฤษแทน',
  th: 'เครื่องพิมพ์ไม่รองรับภาษาไทย (ต้องใช้ PC874) — พิมพ์เป็นอังกฤษแทน',
}

function PrintFallbackToast({ lang, onDismiss, onDismissAlways }: {
  lang: 'lo' | 'th'
  onDismiss: () => void
  onDismissAlways: () => void
}) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 6000)
    return () => clearTimeout(t)
  }, [onDismiss])

  return (
    <div style={{
      position: 'fixed', bottom: 80, left: '50%', transform: 'translateX(-50%)',
      zIndex: 400, display: 'flex', alignItems: 'center', gap: 12,
      backgroundColor: '#1e1a10', border: '1px solid rgba(245,158,11,0.45)',
      borderRadius: 12, padding: '12px 16px', boxShadow: '0 4px 24px rgba(0,0,0,0.6)',
      maxWidth: 520, width: 'calc(100vw - 40px)',
    }}>
      <span style={{ fontSize: 16, flexShrink: 0 }}>🖨️</span>
      <span style={{ flex: 1, fontSize: 12, color: 'rgba(255,255,255,0.75)', lineHeight: 1.5 }}>
        {FALLBACK_MSG[lang]}
      </span>
      <button
        onClick={onDismissAlways}
        title="ไม่ต้องแสดงคำเตือนนี้อีก"
        style={{
          padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.12)',
          backgroundColor: 'transparent', color: 'rgba(255,255,255,0.35)',
          fontSize: 10, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
        }}
      >
        ไม่ต้องแสดงอีก
      </button>
      <button
        onClick={onDismiss}
        style={{
          background: 'none', border: 'none', color: 'rgba(255,255,255,0.25)',
          fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: '0 2px', flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  )
}
