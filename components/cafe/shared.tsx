'use client'

import React from 'react'
import { PieChart, Pie, Cell } from 'recharts'
import { BAD, CARD, CTL, LINE, MAIN, OK, tint, wordsOn } from '@/lib/site-colors'
import { dbErrorText } from '@/lib/supabase-auth'

// ─── Constants ────────────────────────────────────────────────────────────────

export const SUPABASE_URL = 'https://fmsdfcsqdpdlppucuptn.supabase.co'
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtc2RmY3NxZHBkbHBwdWN1cHRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIwMTgxNDksImV4cCI6MjA4NzU5NDE0OX0.LQ8kzdNml5HK4m12Mj4fPm2FL8MXc17vDAfrKl6sRS4'
export const AI_ANALYST_URL = `${SUPABASE_URL}/functions/v1/ai-analyst`

// ─── Shared Types ─────────────────────────────────────────────────────────────

export type Tab = 'dashboard' | 'menu' | 'categories' | 'stock' | 'settings' | 'staff' | 'customers' | 'finance' | 'ai' | 'audit' | 'recipe-cost'

export type HourlySale = { hour: number; sales: number; order_count: number }

export type CustomStat = { category: string; label: string; cnt: number }

export type QueuePerf = { peak_hour: number; orders_per_hour: number; today_orders: number }

export type StockVal = {
  total_value: number
  low_count:   number
  top_used:    { name: string; used_qty: number; unit: string }[]
}

export type Category = {
  id: string; name: string; name_th: string | null; name_lo: string | null; parent_id: string | null
}

export type CategoryJoin = { id: string; name: string; name_th: string | null } | null

export type Recipe = {
  id: string; product_name: string; product_name_th: string | null; product_name_lo: string | null
  price_lak: number; is_active: boolean; category: string | null; category_id: string | null
  categories: CategoryJoin | CategoryJoin[]
}

export type InventoryItem = {
  id: string; name: string; name_th: string | null; name_lo: string | null
  current_qty: number; unit: string; reorder_point: number | null
  supplier: string | null; supplier_phone: string | null
}

export type SiteSettings = {
  shop_name: string; shop_name_th: string; shop_name_lo: string; ticker_text: string
}

export type Customer = {
  id: string; name: string | null; phone: string | null; nationality: string | null
  language_pref: string; allergies: string[]; loyalty_points: number
  visit_count: number; lifetime_spend_lak: number; email: string | null
  created_at: string; updated_at: string
}

export type PurchaseEntry = {
  id: string; inventory_name: string | null; unit: string | null; staff_name: string | null
  qty_purchased: number; unit_price_lak: number; market_price_lak: number | null
  supplier: string | null; status: string; flag_reason: string | null
  receipt_url: string | null; weigh_image_url: string | null; created_at: string
  inventory_id?: string; staff_id?: string
}

export type AuditLog = {
  id: string; created_at: string; action: string; table_name: string
  record_id: string | null; payload: Record<string, unknown>
}

export type LeaveRequest = {
  id: string; staff_id: string; leave_type: string
  start_date: string; end_date: string; reason: string | null
  status: string; created_at: string
  staff?: { name: string | null } | null
}

export type InventorySimple = { id: string; name: string; unit: string }

export type FullSettings = {
  shop_name: string; shop_name_th: string; shop_name_lo: string
  shop_address: string; shop_phone: string; shop_email: string
  shop_facebook: string; shop_instagram: string; shop_line: string
  open_time: string; close_time: string; open_days: string
  currency_primary: string; currency_secondary: string
  vat_percent: string; service_charge_percent: string; receipt_auto_print: string
  ticker_text: string; queue_ticker_text: string; queue_display_mode: string
  low_stock_alert_line_token: string; daily_report_line_token: string
  low_stock_alert_enabled: string; daily_report_enabled: string
  ai_analyst_enabled: string
  payment_banks: string
  qr_payment_number: string
  qr_payment_name: string
  shop_lat: string
  shop_lng: string
  // ─── Cost Management ──────────────────────────────────────────────────────
  cost_cup_lid: string       // ₭ per cup (default 2500)
  cost_straw: string         // ₭ per straw (default 210)
  cost_bag: string           // ₭ per takeaway bag (default 500)
  cost_bag_pct: string       // % of customers who take a bag (default 30)
  cost_other_pkg: string     // ₭ other packaging per cup (default 0)
  cost_waste_pct: string     // waste & loss factor % (default 15)
  cost_ice_bag_price: string // ₭ per 30 kg bag of ice (default 20000)
  cost_ice_melt_pct: string  // % that melts before use (default 30)
  cost_ice_per_cup_g: string // grams of ice per cold cup (default 175)
  overhead_rent: string              // ₭/month
  overhead_electric: string          // ₭/month
  overhead_water: string             // ₭/month
  overhead_internet: string          // ₭/month
  overhead_salary: string            // ₭/month (sum of staff salaries)
  overhead_consumables_json: string  // JSON: { id, name, amount }[]
  overhead_other_json: string        // JSON: { id, name, amount }[]
  target_cups_month: string          // target cups/month for overhead-per-cup calc (default 500)
}

export type RecipeEdit = {
  product_name: string; product_name_th: string; product_name_lo: string
  price_str: string; category_id: string
}

export type StockDetail = {
  id: string; name: string; name_th: string | null; name_lo: string | null; unit: string
  current_qty: number; reorder_point: number | null; max_quantity: number | null
  cost_per_unit: number | null; stock_value: number
  storage_location: string | null; expiry_days: number | null; expiry_days_remaining: number | null
  supplier: string | null; supplier_phone: string | null
  secondary_supplier: string | null; secondary_supplier_phone: string | null
  notes: string | null; is_active: boolean
  daily_usage: number; days_until_empty: number | null
  last_price: number | null; last_purchased_at: string | null
}

export type InventoryForm = {
  name: string; name_th: string; name_lo: string; unit: string
  reorder_point: string; max_quantity: string
  cost_per_unit: string; storage_location: string; expiry_days: string
  supplier: string; supplier_phone: string
  secondary_supplier: string; secondary_supplier_phone: string
  notes: string
}

export type UsageStat = { day: string; used_qty: number }

export type ReceiveForm = { qty: string; cost: string; free: boolean; paidFrom: '' | 'drawer' | 'owner' | 'transfer'; supplier: string; note: string }

export type RecipeIngredient = {
  id: string; inventory_id: string; name: string; name_th: string | null
  qty_required: number; unit: string
}

export type RecipeFull = {
  requires_customization?: boolean // read beside get_menu_with_stats, which does not return it
  id: string; product_name: string; product_name_th: string | null; product_name_lo: string | null
  price_lak: number; is_active: boolean; is_seasonal: boolean; seasonal_note: string | null
  is_archived: boolean
  category: string | null; category_id: string | null
  description_en: string | null; description_th: string | null; description_lo: string | null
  preparation_time: number | null; calories: number | null
  allergens: string[]; cost_per_cup_lak: number | null; image_url: string | null
  total_qty_30d: number; total_sales_30d: number; calc_cost: number; margin_pct: number
  ingredients: RecipeIngredient[]
}

export type RecipeFullEdit = {
  asks_options: boolean | null // null = as the category says
  product_name: string; product_name_th: string; product_name_lo: string
  description_en: string; description_th: string; description_lo: string
  price_str: string; cost_str: string; prep_str: string; cal_str: string
  allergens: string[]; category_id: string
  is_seasonal: boolean; seasonal_note: string; image_url: string
}

export type DaySale = { day: string; qty: number; sales: number }

export type CatNode = {
  id: string; name: string; name_th: string | null; name_lo: string | null
  description_en: string | null; description_th: string | null; description_lo: string | null
  icon: string | null; color: string | null
  parent_id: string | null; sort_order: number; is_active: boolean; menu_count: number
  children?: CatNode[]
}

export type CatEdit = {
  name: string; name_th: string; name_lo: string
  icon: string; color: string; parent_id: string; sort_order: string
}

export type PaymentBank = {
  id: string
  name: string
  account_number: string
  account_name: string
  color: string
}

export type StaffMember = {
  id: string; name: string; name_th: string | null; name_lo: string | null
  phone: string | null; avatar_url: string | null
  salary: number | null; salary_type: string | null; hours_per_day: number | null
  start_date: string | null; is_active: boolean; is_verified: boolean
  scheduled_start_time: string | null; rating: number | null
  skills: string[] | null; notes: string | null
}

// rows of get_staff_today_status() / get_staff_analytics() (shapes as in migration 082)
export type StaffToday = {
  id: string; name: string; name_th: string | null; photo_url: string | null
  clock_in: string | null; clock_out: string | null
  today_status: string; late_minutes: number | null
}

export type StaffAnalytics = {
  staff_id: string; name: string; photo_url: string | null
  days_present: number; total_hours: number
  punctuality_pct: number; total_orders: number
}

export type AttendanceRow = {
  staff_id: string; staff_name: string; report_date: string
  clock_in: string | null; clock_out: string | null
  status: string; late_minutes: number | null
}

export type StaffForm = {
  name: string; name_th: string; name_lo: string
  phone: string; salary: string; salary_type: string; hours_per_day: string
  role: string
  start_date: string; scheduled_start_time: string
  skills: string; notes: string; pin: string
}

// ─── Constants (non-color) ───────────────────────────────────────────────────

export const STORAGE_OPTIONS = [
  { value: 'fridge',  label: '🧊 ตู้เย็น' },
  { value: 'freezer', label: '❄️ Freezer' },
  { value: 'shelf',   label: '📦 ชั้นวาง' },
  { value: 'counter', label: '🍳 Counter' },
]

export const ALLERGENS = ['นม', 'กลูเตน', 'ถั่ว', 'ไข่', 'ซีฟู้ด']

export const DEFAULT_SETTINGS: FullSettings = {
  shop_name: '', shop_name_th: '', shop_name_lo: '',
  shop_address: '', shop_phone: '', shop_email: '',
  shop_facebook: '', shop_instagram: '', shop_line: '',
  open_time: '07:00', close_time: '22:00', open_days: '["mon","tue","wed","thu","fri","sat","sun"]',
  currency_primary: 'LAK', currency_secondary: 'THB',
  vat_percent: '0', service_charge_percent: '0', receipt_auto_print: 'false',
  ticker_text: '', queue_ticker_text: '', queue_display_mode: 'standard',
  low_stock_alert_line_token: '', daily_report_line_token: '',
  low_stock_alert_enabled: 'false', daily_report_enabled: 'false',
  ai_analyst_enabled: 'false',
  payment_banks: '[]',
  qr_payment_number: '',
  qr_payment_name: '',
  shop_lat: '',
  shop_lng: '',
  // Cost Management defaults
  cost_cup_lid: '2500', cost_straw: '210', cost_bag: '500', cost_bag_pct: '30',
  cost_other_pkg: '0', cost_waste_pct: '15',
  cost_ice_bag_price: '20000', cost_ice_melt_pct: '30', cost_ice_per_cup_g: '175',
  overhead_rent: '0', overhead_electric: '0', overhead_water: '0',
  overhead_internet: '0', overhead_salary: '0',
  overhead_consumables_json: '', overhead_other_json: '',
  target_cups_month: '500',
}

export const DAYS_OF_WEEK = [
  { key: 'mon', label: 'จ' }, { key: 'tue', label: 'อ' }, { key: 'wed', label: 'พ' },
  { key: 'thu', label: 'พฤ' }, { key: 'fri', label: 'ศ' }, { key: 'sat', label: 'ส' },
  { key: 'sun', label: 'อา' },
]

export const ICON_OPTIONS = [
  '☕','🍵','🧋','🥤','🍹','🍰','🧁','🍫','🥐','🥪',
  '🌿','🍋','🍓','🫐','🍊','🌸','⭐','🔥','✨','❄️',
  '🎯','💫','🌙','🌺','🍃','🧃','🫖','🥛','🍮','🎂',
]

// ─── Helper functions ─────────────────────────────────────────────────────────

// get_all_staff answers only a signed-in owner/manager of the real shop: say so instead of showing an empty list
export function staffListError(e: { code?: string; message: string }): string {
  return e.code === '42501'
    ? 'อ่านรายชื่อพนักงานไม่ได้: ต้องล็อกอินเป็นเจ้าของหรือผู้จัดการร้าน ลองออกจากระบบแล้วเข้าใหม่'
    : `อ่านรายชื่อพนักงานไม่ได้: ${dbErrorText(e)}`
}

// Cost of a menu price, or null when it is not known. 0 is "not known": the ingredients have no price yet,
// and 0 would show as a perfect 100% margin.
export function knownCost(c: { line_count: number; cost_normal: number | null }): number | null {
  return c.line_count > 0 && Number(c.cost_normal) > 0 ? Number(c.cost_normal) : null
}

export function fmtLAK(n: number): string {
  return new Intl.NumberFormat('lo-LA').format(Math.round(n)) + ' ₭'
}

export function fmtK(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M'
  if (n >= 1000)    return (n / 1000).toFixed(0) + 'k'
  return String(Math.round(n))
}

export function fmtHour(h: number): string {
  return String(h).padStart(2, '0') + 'h'
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', {
    day: '2-digit', month: 'short', year: '2-digit', timeZone: 'Asia/Vientiane',
  })
}

// the shop's date (Laos time), not UTC: before 07:00 in Laos UTC is still yesterday
export function todayISO(): string {
  return todayVientiane()
}

// the calendar day a Date shows on this device; toISOString() gives the day before for anything until 07:00 in Laos
export function dayISO(d: Date): string {
  return d.toLocaleDateString('en-CA')
}

export function todayVientiane(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
}

export function getCategoryData(c: CategoryJoin | CategoryJoin[]): CategoryJoin {
  if (Array.isArray(c)) return c[0] ?? null
  return c
}

export function currentHourVientiane(): number {
  return parseInt(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Vientiane' }), 10)
}

export function storageIcon(loc: string | null): string {
  if (loc === 'fridge')  return '🧊'
  if (loc === 'freezer') return '❄️'
  if (loc === 'counter') return '🍳'
  return '📦'
}

export function emptyInventoryForm(): InventoryForm {
  return {
    name: '', name_th: '', name_lo: '', unit: 'g',
    reorder_point: '', max_quantity: '',
    cost_per_unit: '', storage_location: 'shelf', expiry_days: '',
    supplier: '', supplier_phone: '',
    secondary_supplier: '', secondary_supplier_phone: '',
    notes: '',
  }
}

export function emptyStaffForm(): StaffForm {
  return {
    name: '', name_th: '', name_lo: '', phone: '',
    salary: '', salary_type: 'monthly', hours_per_day: '8', role: 'barista',
    start_date: todayISO(),
    scheduled_start_time: '08:00',
    skills: '', notes: '', pin: '',
  }
}

export function emptyEditCat(): CatEdit {
  return { name: '', name_th: '', name_lo: '', icon: '', color: '#c9a84c', parent_id: '', sort_order: '0' }
}

export function toEdit(r: RecipeFull): RecipeFullEdit {
  return {
    asks_options: r.requires_customization ?? true,
    product_name: r.product_name, product_name_th: r.product_name_th ?? '',
    product_name_lo: r.product_name_lo ?? '',
    description_en: r.description_en ?? '', description_th: r.description_th ?? '',
    description_lo: r.description_lo ?? '',
    price_str: String(r.price_lak), cost_str: String(r.cost_per_cup_lak ?? ''),
    prep_str: String(r.preparation_time ?? ''), cal_str: String(r.calories ?? ''),
    allergens: r.allergens ?? [], category_id: r.category_id ?? '',
    is_seasonal: r.is_seasonal, seasonal_note: r.seasonal_note ?? '', image_url: r.image_url ?? '',
  }
}

export function emptyEdit(): RecipeFullEdit {
  return {
    asks_options: null,
    product_name: '', product_name_th: '', product_name_lo: '',
    description_en: '', description_th: '', description_lo: '',
    price_str: '', cost_str: '', prep_str: '', cal_str: '',
    allergens: [], category_id: '', is_seasonal: false, seasonal_note: '', image_url: '',
  }
}

// ─── Shared Styles ────────────────────────────────────────────────────────────

export const inputStyle: React.CSSProperties = {
  backgroundColor: 'var(--site-card)',
  border: `1px solid ${CTL}`,
  borderRadius: 7, color: 'var(--site-text)', fontSize: 14,
  padding: '8px 12px', boxSizing: 'border-box', width: '100%',
}

export const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: 'var(--site-sec)',
  marginBottom: 5, 
}

export function btnStyle(bg: string): React.CSSProperties {
  return {
    backgroundColor: bg, border: 'none', borderRadius: 8,
    color: wordsOn(bg),
    cursor: 'pointer', fontSize: 13, fontWeight: 600, padding: '8px 16px', flexShrink: 0,
  }
}

export function btnStyleSm(bg: string, color?: string): React.CSSProperties {
  return { ...btnStyle(bg), padding: '4px 10px', fontSize: 12, color: color ?? wordsOn(bg) }
}

// ─── Small Components ─────────────────────────────────────────────────────────

export function Badge({ label, bg, color }: { label: string; bg: string; color: string }) {
  return (
    <span style={{
      fontSize: 11, fontWeight: 600, lineHeight: 1,
      padding: '3px 9px', borderRadius: 20,
      backgroundColor: bg, color, whiteSpace: 'nowrap', flexShrink: 0,
    }}>{label}</span>
  )
}

/** ok is said by the caller: guessing it from the words once showed "already saved" in red, and staff would receive the stock again */
export type Notice = { ok: boolean; text: string }

export function Toast({ msg }: { msg: Notice | null }) {
  if (!msg) return null
  return (
    <div style={{
      marginBottom: 16, padding: '10px 16px', borderRadius: 8, fontSize: 13,
      backgroundColor: msg.ok ? 'color-mix(in srgb, var(--site-ok) 10%, transparent)' : 'color-mix(in srgb, var(--site-bad) 10%, transparent)',
      border: `1px solid ${msg.ok ? tint(OK, 27) : tint(BAD, 27)}`,
      color: msg.ok ? OK : BAD,
    }}>{msg.text}</div>
  )
}

export function LoadingSpinner() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 0', color: 'var(--site-sec)', fontSize: 14 }}>
      กำลังโหลด...
    </div>
  )
}

export function SectionCard({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div style={{ backgroundColor: CARD, border: `1px solid ${LINE}`, borderRadius: 14, overflow: 'hidden' }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: '16px 22px', borderBottom: `1px solid ${LINE}`,
      }}>
        <span style={{ fontSize: 12, color: MAIN, fontWeight: 600 }}>{title}</span>
        {action}
      </div>
      <div style={{ padding: '20px 22px' }}>{children}</div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  // the control sits inside the label, so a screen reader says the label as its name
  return <label style={{ display: 'block' }}><span style={labelStyle}>{label}</span>{children}</label>
}

export function KPICard({
  label, value, change, sub, accent, warn,
}: {
  label: string; value: string; change?: number; sub?: string; accent?: boolean; warn?: boolean
}) {
  const hasPct    = change !== undefined
  const pctColor  = hasPct ? (change >= 0 ? OK : BAD) : undefined
  const pctLabel  = hasPct
    ? `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}% จากเมื่อวาน`
    : undefined

  return (
    <div style={{
      backgroundColor: accent ? tint(MAIN, 5) : CARD,
      border: `1px solid ${warn ? tint(BAD, 33) : accent ? tint(MAIN, 27) : LINE}`,
      borderRadius: 12, padding: '18px 20px',
      display: 'flex', flexDirection: 'column', gap: 5,
    }}>
      <div style={{ fontSize: 11, color: 'var(--site-sec)',  }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: accent ? MAIN : warn ? BAD : 'var(--site-text)', lineHeight: 1.1, letterSpacing: '-0.5px' }}>{value}</div>
      {pctLabel && <div style={{ fontSize: 12, fontWeight: 600, color: pctColor }}>{pctLabel}</div>}
      {sub && !pctLabel && <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>{sub}</div>}
    </div>
  )
}

// ─── Donut Chart ──────────────────────────────────────────────────────────────

export type DonutEntry = { name: string; value: number }

export function DonutChart({ title, data, colors }: { title: string; data: DonutEntry[]; colors: string[] }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  if (total === 0) {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 12, color: MAIN, marginBottom: 12 }}>{title}</div>
        <div style={{ fontSize: 13, color: 'var(--site-sec)', padding: '32px 0' }}>ยังไม่มีข้อมูล</div>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 12, color: MAIN,  }}>{title}</div>
      <div style={{ position: 'relative' }}>
        <PieChart width={160} height={160}>
          <Pie data={data} cx={80} cy={80} innerRadius={48} outerRadius={72}
            paddingAngle={3} startAngle={90} endAngle={450} dataKey="value">
            {data.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}
          </Pie>
        </PieChart>
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%)',
          textAlign: 'center', pointerEvents: 'none',
        }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--site-text)', lineHeight: 1 }}>{total}</div>
          <div style={{ fontSize: 10, color: 'var(--site-sec)' }}>รายการ</div>
        </div>
      </div>
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {data.map((d, i) => (
          <div key={d.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: colors[i % colors.length], flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: 'var(--site-sec)' }}>{d.name}</span>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--site-sec)' }}>{d.value}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--site-text)', minWidth: 34, textAlign: 'right' }}>
                {Math.round(d.value / total * 100)}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// a list that could not be read stays on the screen as that, never as an empty list
export function LoadError({ what, error, onRetry }: { what: string; error: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '12px 16px', marginBottom: 16, borderRadius: 10, border: `1px solid ${tint(BAD, 27)}`, backgroundColor: tint(BAD, 6), color: BAD, fontSize: 13 }}>
      <span style={{ flex: '1 1 200px' }}>โหลด{what}ไม่ได้: {error}</span>
      <button onClick={onRetry} style={btnStyleSm(tint(BAD, 13), BAD)}>ลองใหม่</button>
    </div>
  )
}

// ─── Switch (settings, categories, AI) ────────────────────────────────────────

export const switchButton: React.CSSProperties = {
  width: 44, height: 44, padding: 0, border: 'none', background: 'none', cursor: 'pointer', flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
}

export function SettingsToggle({ value, onChange, label, sub }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: `1px solid ${LINE}` }}>
      <div>
        <div style={{ fontSize: 13, color: 'var(--site-text)' }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 2 }}>{sub}</div>}
      </div>
      <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} style={switchButton}>
        <span style={{ display: 'block', width: 42, height: 23, borderRadius: 12, position: 'relative', backgroundColor: value ? MAIN : CTL, transition: 'background .2s' }}>
          <span style={{
            position: 'absolute', top: 3, left: value ? 22 : 3, width: 17, height: 17, borderRadius: '50%',
            backgroundColor: '#fff', transition: 'left .2s',
          }} />
        </span>
      </button>
    </div>
  )
}
