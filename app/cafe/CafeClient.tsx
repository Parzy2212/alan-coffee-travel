'use client'

import { markSaved, mayLeave, useUnsaved } from '@/lib/unsaved'
import Link from 'next/link'
import { lazy, Suspense, useEffect, useState, useCallback, useRef } from 'react'
import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { supabase } from '@/lib/supabase'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { MoneyInput } from '@/components/MoneyInput'
import { CurrencySection } from '@/components/shop/CurrencySection'
import { DEFAULT_RATES, parseRates, parseDisplayCurrencies } from '@/lib/currency'
import { RECEIPT_LAYOUT_DEFAULTS, SHOP_DEVICE_KEYS, applyShopSettingsToDevice, readDeviceShopSetting } from '@/lib/shop-device-settings'
import { COST_KEYS } from '@/components/cafe/ShopCostSection'
import { LoadError, Badge, Toast, LoadingSpinner, SectionCard, Field, inputStyle, btnStyle, btnStyleSm, INPUT_BORDER } from '@/components/cafe/shared'
import type { Notice, StaffToday, StaffAnalytics } from '@/components/cafe/shared'
import { AvatarDropdown } from '@/components/AvatarDropdown'
import { useAuth } from '@/contexts/AuthContext'
import { fetchSalesSummary, laoDate, marginPct, type SalesSummary } from '@/lib/sales-summary'
import { greeting } from '@/lib/greeting'

const LazyMenuTab        = lazy(() => import('@/components/cafe/MenuTab'))
const LazyStockTab       = lazy(() => import('@/components/cafe/StockTab'))
const LazyStaffTab       = lazy(() => import('@/components/cafe/StaffTab'))
const LazyFinanceTab     = lazy(() => import('@/components/cafe/FinanceTab'))
const LazyRecipeCostTab  = lazy(() => import('@/components/cafe/RecipeCostTab'))
const LazyScheduleTab    = lazy(() => import('@/components/cafe/ScheduleTab'))
const LazyCustomersTab   = lazy(() => import('@/components/cafe/CustomersTab').then(m => ({ default: m.CustomersTab })))
import { WelcomeBanner }           from '@/components/cafe/WelcomeBanner'
import { GettingStartedChecklist } from '@/components/cafe/GettingStartedChecklist'
import { QuickActionsFAB }         from '@/components/cafe/QuickActionsFAB'
import { TodayStatsBar }           from '@/components/TodayStatsBar'
import { useSoloMode }             from '@/lib/solo-mode'
import { AppNav }                  from '@/components/AppNav'
import { CAFE_TABS, cafeTabLabel }  from '@/lib/app-nav'

// ─── Constants ────────────────────────────────────────────────────────────────

const SUPABASE_URL = 'https://fmsdfcsqdpdlppucuptn.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtc2RmY3NxZHBkbHBwdWN1cHRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIwMTgxNDksImV4cCI6MjA4NzU5NDE0OX0.LQ8kzdNml5HK4m12Mj4fPm2FL8MXc17vDAfrKl6sRS4'
const AI_ANALYST_URL = `${SUPABASE_URL}/functions/v1/ai-analyst`

const GOLD    = '#c9a84c'
const GOLD_DIM = '#c9a84c88'
const BLACK   = '#0a0a0a'
const DARK    = '#111'
const CARD    = '#161616'
const CARD2   = '#1a1a1a'
const BORDER  = 'rgba(201,168,76,0.15)'
const RED     = '#ff4d4d'
const GREEN   = '#4cba7f'
const ORANGE  = '#ff9933'

// ─── Types ────────────────────────────────────────────────────────────────────

type Tab = 'dashboard' | 'menu' | 'categories' | 'stock' | 'settings' | 'staff' | 'customers' | 'finance' | 'ai' | 'audit' | 'recipe-cost' | 'schedule'

type HourlySale = { hour: number; sales: number; order_count: number }

type CustomStat = { category: string; label: string; cnt: number }

type QueuePerf = { peak_hour: number; orders_per_hour: number; today_orders: number }

type StockVal = {
  total_value: number
  low_count:   number
  top_used:    { name: string; used_qty: number; unit: string }[]
}

type AuditLog = {
  id: string; created_at: string; action: string; table_name: string
  record_id: string | null; payload: Record<string, unknown>; staff_name: string | null
}

type Alert = {
  id: string; type: string; severity: 'low' | 'medium' | 'high' | 'critical'
  message: string; data: Record<string, unknown> | null
  created_at: string; acknowledged_at: string | null; status: string
}

type FullSettings = {
  shop_name: string; shop_name_th: string; shop_name_lo: string
  shop_address: string; shop_phone: string; shop_email: string
  shop_facebook: string; shop_instagram: string; shop_line: string
  open_time: string; close_time: string; open_days: string
  currency_primary: string; currency_secondary: string
  vat_percent: string; service_charge_percent: string; receipt_auto_print: string
  discount_round_step: string
  ticker_text: string; queue_ticker_text: string; queue_display_mode: string
  low_stock_alert_line_token: string; daily_report_line_token: string
  low_stock_alert_enabled: string; daily_report_enabled: string
  ai_analyst_enabled: string
  alan_insights_enabled: string
  payment_banks: string
  qr_payment_number: string
  qr_payment_name: string
  shop_lat: string
  shop_lng: string
  // Telegram notifications
  telegram_bot_token: string; telegram_chat_id: string; telegram_enabled: string
  telegram_notify_low_stock: string; telegram_notify_daily_report: string
  telegram_notify_large_order: string; telegram_large_order_threshold: string
  receipt_footer: string
  // Shop-wide receipt layout + exchange rates (migration 056); each device keeps a copy
  receipt_show_logo: string; receipt_show_receipt_num: string; receipt_show_staff: string
  receipt_show_queue_large: string; receipt_show_item_price: string
  receipt_extra_line_1: string; receipt_extra_line_2: string; receipt_blank_lines: string
  exchange_rates: string; display_currencies: string
}

const DEFAULT_SETTINGS: FullSettings = {
  shop_name: '', shop_name_th: '', shop_name_lo: '',
  shop_address: '', shop_phone: '', shop_email: '',
  shop_facebook: '', shop_instagram: '', shop_line: '',
  open_time: '07:00', close_time: '22:00', open_days: '["mon","tue","wed","thu","fri","sat","sun"]',
  currency_primary: 'LAK', currency_secondary: 'THB',
  vat_percent: '0', service_charge_percent: '0', receipt_auto_print: 'false',
  discount_round_step: '1000',
  ticker_text: '', queue_ticker_text: '', queue_display_mode: 'standard',
  low_stock_alert_line_token: '', daily_report_line_token: '',
  low_stock_alert_enabled: 'false', daily_report_enabled: 'false',
  ai_analyst_enabled: 'false',
  alan_insights_enabled: 'true',
  payment_banks: '[]',
  qr_payment_number: '',
  qr_payment_name: '',
  shop_lat: '',
  shop_lng: '',
  telegram_bot_token: '', telegram_chat_id: '', telegram_enabled: 'false',
  telegram_notify_low_stock: 'true', telegram_notify_daily_report: 'true',
  telegram_notify_large_order: 'true', telegram_large_order_threshold: '500000',
  receipt_footer: '',
  ...RECEIPT_LAYOUT_DEFAULTS,
  exchange_rates: JSON.stringify(DEFAULT_RATES), display_currencies: '["USD","THB"]',
}

// This page runs as the anon role, so secrets must never be loaded into or saved from the browser.
const SECRET_SETTING_KEYS: readonly string[] = ['telegram_bot_token', 'low_stock_alert_line_token', 'daily_report_line_token']
const HIDDEN_UNTIL_FIXED: boolean = false

const SAVABLE_SETTING_KEYS = (Object.keys(DEFAULT_SETTINGS) as (keyof FullSettings)[])
  .filter(k => !SECRET_SETTING_KEYS.includes(k))
const isSavableKey = (k: string): k is keyof FullSettings => (SAVABLE_SETTING_KEYS as string[]).includes(k)
// Shop costs live in ต้นทุนเมนู now, but backups still carry them
const isBackupKey = (k: string): boolean => isSavableKey(k) || (COST_KEYS as string[]).includes(k)
// update_site_setting rejects these (migration 051); they go through update_payment_setting
const PAYMENT_SETTING_KEYS: readonly string[] = ['payment_banks', 'qr_payment_number', 'qr_payment_name']

const DAYS_OF_WEEK = [
  { key: 'mon', label: 'จ' }, { key: 'tue', label: 'อ' }, { key: 'wed', label: 'พ' },
  { key: 'thu', label: 'พฤ' }, { key: 'fri', label: 'ศ' }, { key: 'sat', label: 'ส' },
  { key: 'sun', label: 'อา' },
]

type StockDetail = {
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

type CatNode = {
  id: string; name: string; name_th: string | null; name_lo: string | null
  description_en: string | null; description_th: string | null; description_lo: string | null
  icon: string | null; color: string | null
  parent_id: string | null; sort_order: number; is_active: boolean; menu_count: number
  children?: CatNode[]
}

type CatEdit = {
  name: string; name_th: string; name_lo: string
  icon: string; color: string; parent_id: string; sort_order: string
}

type PaymentBank = {
  id: string
  name: string
  account_number: string
  account_name: string
  color: string
}

const ICON_OPTIONS = [
  '☕','🍵','🧋','🥤','🍹','🍰','🧁','🍫','🥐','🥪',
  '🌿','🍋','🍓','🫐','🍊','🌸','⭐','🔥','✨','❄️',
  '🎯','💫','🌙','🌺','🍃','🧃','🫖','🥛','🍮','🎂',
]

function emptyEditCat(): CatEdit {
  return { name: '', name_th: '', name_lo: '', icon: '', color: '#c9a84c', parent_id: '', sort_order: '0' }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtLAK(n: number): string {
  return new Intl.NumberFormat('lo-LA').format(Math.round(n)) + ' ₭'
}

function fmtK(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M'
  if (n >= 1000)    return (n / 1000).toFixed(0) + 'k'
  return String(Math.round(n))
}

function fmtHour(h: number): string {
  return String(h).padStart(2, '0') + 'h'
}

function currentHourVientiane(): number {
  return parseInt(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Vientiane' }), 10)
}

// shown where a figure could not be read, so a failure never looks like 0 or "no sales"
const UNREAD = 'อ่านไม่ได้'
function Unread() {
  return <div style={{ fontSize: 13, color: RED, padding: '12px 0' }}>{UNREAD} ลองโหลดหน้านี้ใหม่</div>
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────

function KPICard({
  label, value, change, sub, accent, warn, tooltip,
}: {
  label: string; value: string; change?: number; sub?: string
  accent?: boolean; warn?: boolean; tooltip?: string
}) {
  const [tipOpen, setTipOpen] = useState(false)
  const hasPct   = change !== undefined
  const pctColor = hasPct ? (change >= 0 ? GREEN : RED) : undefined
  const pctLabel = hasPct
    ? `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}% จากเมื่อวาน`
    : undefined

  return (
    <div style={{
      backgroundColor: accent ? `${GOLD}0e` : CARD,
      border: `1px solid ${warn ? RED + '55' : accent ? GOLD + '44' : BORDER}`,
      borderRadius: 12, padding: '18px 20px',
      display: 'flex', flexDirection: 'column', gap: 5, position: 'relative',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>{label}</div>
        {tooltip && (
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <span
              onMouseEnter={() => setTipOpen(true)}
              onMouseLeave={() => setTipOpen(false)}
              style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', cursor: 'help', userSelect: 'none', lineHeight: 1 }}
            >?</span>
            {tipOpen && (
              <div style={{
                position: 'absolute', bottom: 'calc(100% + 6px)', right: 0,
                backgroundColor: '#1e1e1e', border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 8, padding: '8px 12px', fontSize: 12, color: 'rgba(255,255,255,0.65)',
                minWidth: 180, maxWidth: 240, zIndex: 200, pointerEvents: 'none',
                whiteSpace: 'normal', lineHeight: 1.55, boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
              }}>
                {tooltip}
              </div>
            )}
          </div>
        )}
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, color: accent ? GOLD : warn ? RED : '#fff', lineHeight: 1.1, letterSpacing: '-0.5px' }}>{value}</div>
      {pctLabel && <div style={{ fontSize: 12, fontWeight: 600, color: pctColor }}>{pctLabel}</div>}
      {sub && !pctLabel && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>{sub}</div>}
    </div>
  )
}

// ─── Donut Chart ──────────────────────────────────────────────────────────────

type DonutEntry = { name: string; value: number }

function DonutChart({ title, data, colors }: { title: string; data: DonutEntry[]; colors: string[] }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  if (total === 0) {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 12, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase', marginBottom: 12 }}>{title}</div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', padding: '32px 0' }}>ยังไม่มีข้อมูล</div>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 12, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase' }}>{title}</div>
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
          <div style={{ fontSize: 22, fontWeight: 800, color: '#fff', lineHeight: 1 }}>{total}</div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px' }}>รายการ</div>
        </div>
      </div>
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {data.map((d, i) => (
          <div key={d.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: colors[i % colors.length], flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>{d.name}</span>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{d.value}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#fff', minWidth: 34, textAlign: 'right' }}>
                {Math.round(d.value / total * 100)}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Dashboard Tab ────────────────────────────────────────────────────────────

type Period = 'today' | 'yesterday' | 'week' | 'month'
// from / to: how many days back, for the figures that take dates. days: for the ones that only take "the last N days"
const PERIODS: Record<Period, { label: string; from: number; to: number; days: number | null }> = {
  today:     { label: 'วันนี้',     from: 0,  to: 0, days: 1 },
  yesterday: { label: 'เมื่อวาน', from: 1,  to: 1, days: null },
  week:      { label: '7 วัน',     from: 6,  to: 0, days: 7 },
  month:     { label: '30 วัน',    from: 29, to: 0, days: 30 },
}
const NOT_ASKED = { data: null, error: null }

function DashboardTab() {
  const { user } = useAuth()
  // null = could not be read; the screen says so instead of showing 0
  const [sales,        setSales]        = useState<SalesSummary | null>(null)
  const [yesterday,    setYesterday]    = useState<SalesSummary | null>(null)
  const [hourly,       setHourly]       = useState<HourlySale[] | null>(null)
  const [custom,       setCustom]       = useState<CustomStat[] | null>(null)
  const [qperf,        setQperf]        = useState<QueuePerf | null>(null)
  const [sval,         setSval]         = useState<StockVal | null>(null)
  const [loading,      setLoading]      = useState(true)
  const [salesErr,     setSalesErr]     = useState<string | null>(null)
  const [rpcErr,       setRpcErr]       = useState<string | null>(null)
  const [period,       setPeriod]       = useState<Period>('today')
  const newestSales = useRef<Promise<void>>(Promise.resolve())

  const loadSales = useCallback(() => {
    const run = async (): Promise<void> => {
      const { from, to } = PERIODS[period]
      const [sum, yest, hours] = await Promise.allSettled([
        fetchSalesSummary(laoDate(from), laoDate(to)),
        fetchSalesSummary(laoDate(1), laoDate(1)),
        authClient.rpc('get_hourly_sales', { p_date: laoDate(to) }).then(({ data, error }) => {
          if (error) throw new Error(dbErrorText(error))
          return data as HourlySale[]
        }),
      ])
      // a newer period or bill is already loading: this call is finished only when that one is,
      // or the spinner would end over the previous period's figures
      if (mine !== newestSales.current) return newestSales.current
      const failed = [sum, yest, hours].find(r => r.status === 'rejected')
      setSalesErr(failed ? (failed.reason instanceof Error ? failed.reason.message : String(failed.reason)) : null)
      setSales(sum.status === 'fulfilled' ? sum.value : null)
      setYesterday(yest.status === 'fulfilled' ? yest.value : null)
      setHourly(hours.status === 'fulfilled' ? hours.value : null)
    }
    const mine = run()
    newestSales.current = mine
    return mine
  }, [period])

  useEffect(() => {
    async function load() {
      setLoading(true)
      // these count back from today (p_days): yesterday alone cannot be asked, so its screen leaves them out
      const { days } = PERIODS[period]

      const [, cRes, qRes, svRes] = await Promise.all([
        loadSales(),
        days ? authClient.rpc('get_customization_stats', { p_days: days }) : NOT_ASKED,
        days ? authClient.rpc('get_queue_performance', { p_days: days }) : NOT_ASKED,
        days ? authClient.rpc('get_stock_value') : NOT_ASKED,
      ])

      if (stale) return
      const firstError = [cRes, qRes, svRes].find(r => r.error)?.error
      setRpcErr(firstError ? dbErrorText(firstError) : null)

      // each figure that did load is shown; the banner names the first one that failed
      setCustom(cRes.error ? null : cRes.data as CustomStat[])
      setQperf(qRes.error ? null : qRes.data as QueuePerf)
      setSval(svRes.error ? null : svRes.data as StockVal)
      setLoading(false)
    }
    let stale = false
    void load()
    return () => { stale = true }
  }, [period, loadSales])

  // Realtime: refresh the sales figures of the chosen period whenever any order changes
  useEffect(() => {
    const ch = authClient
      .channel('dashboard_orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => { void loadSales() })
      .subscribe()
    return () => { authClient.removeChannel(ch) }
  }, [loadSales])

  if (loading) return <LoadingSpinner />

  // ── Derived ──────────────────────────────────────────────────────────────────
  const pctChange = period === 'today' && sales && sales.bills > 0 && yesterday && yesterday.net > 0
    ? ((sales.net - yesterday.net) / yesterday.net) * 100
    : undefined

  const curHour = currentHourVientiane()
  const chartData = (hourly ?? [])
    .filter(h => h.hour >= 6 && h.hour <= 22)
    .map(h => ({ ...h, label: fmtHour(h.hour), isCurrent: period === 'today' && h.hour === curHour }))

  const sweetData: DonutEntry[] = ['หวานปกติ', 'หวานน้อย', 'ไม่หวาน', 'ไม่ระบุ']
    .map(l => ({ name: l, value: Number(custom?.find(c => c.category === 'sweetness' && c.label === l)?.cnt ?? 0) }))
    .filter(d => d.value > 0)

  const tempData: DonutEntry[] = ['ร้อน', 'เย็น', 'อุ่น', 'ไม่ระบุ']
    .map(l => ({ name: l, value: Number(custom?.find(c => c.category === 'temperature' && c.label === l)?.cnt ?? 0) }))
    .filter(d => d.value > 0)

  const peakHourData = hourly && hourly.length > 0
    ? hourly.reduce((max, h) => h.order_count > max.order_count ? h : max, hourly[0])
    : null

  const periodLabel = PERIODS[period].label
  const periodText  = period === 'week' || period === 'month' ? `${periodLabel}ล่าสุด รวมวันนี้` : periodLabel
  const oneDay      = period === 'today' || period === 'yesterday'
  // only the figures that can be limited to the chosen days are on the screen
  const counted     = period !== 'yesterday'
  const margin      = sales && marginPct(sales)
  const menu        = sales?.menus ?? []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {(salesErr ?? rpcErr) && (
        <div role="alert" style={{ padding: '12px 16px', backgroundColor: '#2a1a0a', border: `1px solid ${GOLD}44`, borderRadius: 8, fontSize: 13, color: GOLD }}>
          โหลดตัวเลขหน้านี้ไม่ครบ ช่องที่เขียนว่า &quot;{UNREAD}&quot; ไม่ใช่ยอด 0: {salesErr ?? rpcErr}
        </div>
      )}

      {/* Personalized greeting */}
      <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', fontStyle: 'italic', marginBottom: 16 }}>
        {greeting(user?.user_metadata?.full_name)}
      </div>

      <WelcomeBanner />
      <GettingStartedChecklist />

      {/* ── Pre-Launch Toolkit ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        {[
          { href: '/cafe/templates',    icon: '⚡', title: 'เมนูสำเร็จรูป (ร้านใหม่)',  sub: 'สร้างเมนูและสต็อกจากชุดสำเร็จ' },
          { href: '/cafe/import',       icon: '📋', title: 'นำเข้าหลายรายการ', sub: 'เพิ่มเมนูหรือวัตถุดิบพร้อมกัน' },
          { href: '/cafe/health-check', icon: '🏥', title: 'ตรวจสอบความพร้อม',   sub: 'เช็คก่อนเปิดร้านจริง' },
        ].map(({ href, icon, title, sub }) => (
          <a key={href} href={href} style={{
            display: 'block', padding: '14px 16px', borderRadius: 12,
            backgroundColor: CARD, border: `1px solid ${BORDER}`,
            textDecoration: 'none', transition: 'border-color 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = GOLD_DIM }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = BORDER }}
          >
            <div style={{ fontSize: 22, marginBottom: 6 }}>{icon}</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', marginBottom: 2 }}>{title}</div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{sub}</div>
          </a>
        ))}
      </div>

      {/* ── Period selector ── */}
      <div style={{ display: 'flex', gap: 8 }}>
        {(Object.keys(PERIODS) as Period[]).map(p => (
          <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)} style={{
            padding: '6px 18px', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600,
            border: `1px solid ${period === p ? GOLD : BORDER}`,
            backgroundColor: period === p ? `${GOLD}18` : 'transparent',
            color: period === p ? GOLD : 'rgba(255,255,255,0.55)',
            transition: 'all 0.15s',
          }}>
            {PERIODS[p].label}
          </button>
        ))}
      </div>

      {/* ── Section 1: KPI Cards ── */}
      <div className="cafe-kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <KPICard
          label={`ยอดขาย (${periodLabel})`}
          value={!sales ? UNREAD : sales.bills === 0 ? '—' : fmtLAK(sales.net)}
          change={pctChange}
          sub={sales && sales.discount > 0 ? `หักส่วนลดแล้ว ${fmtLAK(sales.discount)}` : undefined}
          accent
          tooltip={`ยอดบิลที่ชำระแล้ว${periodText} หลังหักส่วนลด (ไม่รวมบิลยกเลิกและบิลทดสอบ)`}
        />
        {period === 'today' && (
          <KPICard
            label="ยอดขายเมื่อวาน (ทั้งวัน)"
            value={yesterday ? fmtLAK(yesterday.net) : UNREAD}
            tooltip="ยอดบิลที่ชำระแล้วเมื่อวานทั้งวัน หลังหักส่วนลด"
          />
        )}
        <KPICard
          label={`กำไรขั้นต้น (${periodLabel})`}
          value={!sales ? UNREAD : sales.bills === 0 ? '—' : sales.profit === null ? 'ไม่มีข้อมูลต้นทุน' : fmtLAK(sales.profit)}
          sub={[
            margin != null && `กำไร ${Math.round(margin)}%`,
            sales && sales.items_without_cost > 0 && `ไม่รวม ${sales.items_without_cost} รายการที่ไม่มีต้นทุน`,
          ].filter(Boolean).join(' · ') || '—'}
          tooltip="ยอดขายหลังหักส่วนลด − ต้นทุนวัตถุดิบ ณ ตอนขาย (คิดเฉพาะรายการที่มีข้อมูลต้นทุน)"
        />
        <KPICard
          label={`จำนวนบิล (${periodLabel})`}
          value={sales ? String(sales.bills) : UNREAD}
          sub={sales && sales.bills > 0 ? `เฉลี่ย ${fmtLAK(Math.round(sales.net / sales.bills))} ต่อบิล` : '—'}
          tooltip={`จำนวนบิลที่ชำระแล้ว${periodText}`}
        />
        <KPICard
          label={`รายการต่อบิล (${periodLabel})`}
          value={!sales ? UNREAD : sales.bills === 0 ? '—' : `${Math.round(sales.items / sales.bills * 10) / 10} รายการ`}
          sub="เฉลี่ย"
          tooltip={`จำนวนรายการเฉลี่ยต่อ 1 บิล ${periodText}`}
        />
        {counted && <KPICard
          label="วัตถุดิบใกล้หมด"
          value={sval ? `${sval.low_count} รายการ` : UNREAD}
          warn={(sval?.low_count ?? 0) > 0}
          sub={!sval ? '—' : sval.low_count === 0 ? 'สต็อกปกติ' : 'ต้องเติม'}
          tooltip="วัตถุดิบที่เหลือถึงจุดที่ตั้งไว้ว่าต้องสั่งเพิ่ม"
        />}
      </div>

      {!counted && (
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>
          ลูกค้าสั่งแบบไหน สต็อก และช่วงเวลาที่ขาย ดูย้อนเฉพาะเมื่อวานไม่ได้ กด “วันนี้” หรือ “7 วัน”
        </div>
      )}

      {/* ── Section 2: Hourly Sales Chart (one day only) ── */}
      {oneDay && <SectionCard title={`ยอดขายรายชั่วโมง — ${periodLabel}`}>
        {!hourly ? <Unread /> : chartData.length === 0 || chartData.every(d => d.sales === 0) ? (
          <div style={{ position: 'relative', height: 200 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', height: 180, gap: 6, padding: '0 8px' }}>
              {[14, 8, 22, 12, 18, 6, 16, 20, 10, 14, 22, 16, 8, 18, 12, 20, 10].map((h, i) => (
                <div key={i} style={{ flex: 1, height: h, borderRadius: '3px 3px 0 0', backgroundColor: GOLD, opacity: 0.12 }} />
              ))}
            </div>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>{period === 'today' ? 'เริ่มขายเพื่อดูกราฟยอดขายรายชั่วโมง' : 'เมื่อวานไม่มียอดขายช่วง 06-22 น.'}</div>
            </div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barSize={22}>
              <CartesianGrid strokeDasharray="2 4" stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 11 }}
                axisLine={false} tickLine={false}
                interval={1}
              />
              <YAxis
                tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 10 }}
                axisLine={false} tickLine={false}
                tickFormatter={fmtK}
                width={42}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                contentStyle={{ backgroundColor: '#1e1e1e', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: GOLD, fontWeight: 700 }}
                formatter={(v, name) => name === 'sales'
                  ? [fmtLAK(Number(v)), 'ยอดขาย']
                  : [String(v), 'orders']}
              />
              <Bar dataKey="sales" radius={[4, 4, 0, 0]}>
                {chartData.map((d, i) => (
                  <Cell
                    key={i}
                    fill={d.isCurrent ? '#fff' : d.sales > 0 ? GOLD : GOLD_DIM}
                    fillOpacity={d.isCurrent ? 0.9 : d.sales > 0 ? 0.85 : 0.2}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
        <div style={{ display: 'flex', gap: 16, marginTop: 10, fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: GOLD, display: 'inline-block' }} />
            ยอดขาย (กีบ)
          </span>
          {peakHourData && peakHourData.order_count > 0 && (
            <span>ขายดีสุด: <strong style={{ color: GOLD }}>{fmtHour(peakHourData.hour)}</strong> ({peakHourData.order_count} บิล)</span>
          )}
        </div>
      </SectionCard>}

      {/* ── Section 3: Menu Performance Table ── */}
      <SectionCard title={`ยอดขายแยกตามเมนู — ${periodLabel}${sales ? ` (${menu.length} รายการ)` : ''}`}>
        {!sales ? <Unread /> : menu.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 0' }}>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', marginBottom: 10 }}>ยังไม่มีออเดอร์ในช่วงเวลานี้</div>
            <a href="/pos" style={{ fontSize: 12, color: GOLD, textDecoration: 'none', fontWeight: 600 }}>→ เปิดหน้าขาย</a>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                  {['#', 'เมนู', 'จำนวน', 'ยอดขาย', 'กำไรขั้นต้น', 'กำไร %'].map((h, i) => (
                    <th key={h} style={{
                      padding: '8px 12px', textAlign: i <= 1 ? 'left' : 'right',
                      fontSize: 11, color: 'rgba(255,255,255,0.55)', fontWeight: 600,
                      letterSpacing: '1px', textTransform: 'uppercase',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {menu.map((row, i) => {
                  const pct = marginPct(row)
                  const lowMargin = pct !== null && pct < 30
                  const marginColor = pct === null ? 'rgba(255,255,255,0.55)' : pct >= 50 ? GREEN : pct >= 30 ? GOLD : ORANGE
                  return (
                    <tr key={row.recipe_id ?? 'deleted'} style={{
                      borderBottom: '1px solid rgba(255,255,255,0.04)',
                      backgroundColor: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.018)',
                    }}>
                      <td style={{ padding: '10px 12px', color: i < 3 ? GOLD : 'rgba(255,255,255,0.55)', fontWeight: i < 3 ? 800 : 400, width: 32 }}>{i + 1}</td>
                      <td style={{ padding: '10px 12px', color: '#fff', fontWeight: 500 }}>{row.product_name}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'rgba(255,255,255,0.7)', fontVariantNumeric: 'tabular-nums' }}>{row.qty}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{fmtLAK(row.net)}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: row.profit === null ? 'rgba(255,255,255,0.55)' : row.profit < 0 ? RED : GREEN, fontVariantNumeric: 'tabular-nums' }}>
                        {row.profit === null ? 'ไม่มีข้อมูลต้นทุน' : fmtLAK(row.profit)}
                        {row.profit !== null && row.items_without_cost > 0 && (
                          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>ไม่รวม {row.items_without_cost} รายการที่ไม่มีต้นทุน</div>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                          <span style={{ color: marginColor, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {pct === null ? '—' : `${pct.toFixed(1)}%`}
                          </span>
                          {lowMargin && <Badge label="ต่ำ" bg={ORANGE + '22'} color={ORANGE} />}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* ── Section 4: Customization Stats ── */}
      {counted && <SectionCard title={`ลูกค้าสั่งแบบไหน — ${periodLabel}`}>
        {!custom ? <Unread /> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 40 }}>
          <DonutChart
            title="ความหวาน"
            data={sweetData}
            colors={[GOLD, '#e8d5a0', 'rgba(201,168,76,0.3)', 'rgba(255,255,255,0.12)']}
          />
          <DonutChart
            title="อุณหภูมิ"
            data={tempData}
            colors={['#ff7c45', '#5ba8ff', '#ffb347', 'rgba(255,255,255,0.12)']}
          />
        </div>}
      </SectionCard>}

      {/* ── Section 5: Stock & Queue ── */}
      {counted && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>

        {/* Stock card */}
        <SectionCard title="สต็อก & วัตถุดิบ">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 4 }}>มูลค่าสต็อกรวม</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: GOLD }}>{sval ? fmtLAK(sval.total_value) : UNREAD}</div>
              </div>
              {(sval?.low_count ?? 0) > 0 && (
                <Badge label={`${sval?.low_count} ใกล้หมด`} bg={RED + '22'} color={RED} />
              )}
            </div>

            <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: 14 }}>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 10 }}>
                วัตถุดิบที่ใช้มากสุดวันนี้
              </div>
              {!sval ? <Unread /> : sval.top_used.length === 0 ? (
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>ยังไม่มีข้อมูล</div>
              ) : (
                sval.top_used.map((item, i) => (
                  <div key={item.name} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '7px 0',
                    borderBottom: i < sval.top_used.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 16, fontWeight: 900, color: i === 0 ? GOLD : 'rgba(255,255,255,0.55)', width: 20 }}>{i + 1}</span>
                      <span style={{ fontSize: 13, color: '#fff' }}>{item.name}</span>
                    </div>
                    <span style={{ fontSize: 13, color: GOLD, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {item.used_qty} {item.unit}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </SectionCard>

        {/* Queue performance card */}
        <SectionCard title={`ช่วงเวลาที่ขาย — ${periodLabel}`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Peak hour highlight */}
            <div style={{
              backgroundColor: CARD2, borderRadius: 10, padding: '16px 20px',
              border: `1px solid ${GOLD}22`,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <div>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 4 }}>ชั่วโมงที่ขายดีสุด</div>
                <div style={{ fontSize: 36, fontWeight: 900, color: GOLD, letterSpacing: '-1px', lineHeight: 1 }}>
                  {qperf ? fmtHour(qperf.peak_hour) : <Unread />}
                </div>
              </div>
              <div style={{
                width: 64, height: 64, borderRadius: '50%',
                border: `3px solid ${GOLD}44`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 28,
              }}>
                ⏰
              </div>
            </div>

            {/* Stats grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ backgroundColor: CARD2, borderRadius: 8, padding: '12px 14px' }}>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 4 }}>บิลวันนี้</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>{hourly ? hourly.reduce((n, h) => n + h.order_count, 0) : <Unread />}</div>
              </div>
              <div style={{ backgroundColor: CARD2, borderRadius: 8, padding: '12px 14px' }}>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 4 }}>เฉลี่ยบิลต่อชั่วโมง</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>{qperf?.orders_per_hour ?? <Unread />}</div>
              </div>
            </div>

            {/* Mini hourly bar preview */}
            {chartData.length > 0 && (
              <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: 14 }}>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 8, letterSpacing: '1px', textTransform: 'uppercase' }}>
                  กระจายตัวตามชั่วโมง (วันนี้)
                </div>
                <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 40 }}>
                  {chartData.map(d => {
                    const maxCount = Math.max(...chartData.map(x => x.order_count), 1)
                    const h = Math.round((Number(d.order_count) / maxCount) * 40)
                    return (
                      <div
                        key={d.hour}
                        title={`${d.label}: ${d.order_count} บิล`}
                        style={{
                          flex: 1, height: Math.max(h, 3), borderRadius: '2px 2px 0 0',
                          backgroundColor: d.isCurrent ? '#fff'
                            : d.order_count > 0 ? GOLD
                            : 'rgba(255,255,255,0.06)',
                          opacity: d.hour === qperf?.peak_hour ? 1 : 0.65,
                          transition: 'height .3s',
                        }}
                      />
                    )
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 9, color: 'rgba(255,255,255,0.55)' }}>
                  <span>06h</span><span>12h</span><span>18h</span><span>22h</span>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      </div>}

      <QuickActionsFAB />
    </div>
  )
}

// ─── Menu Tab → see components/cafe/MenuTab.tsx ───────────────────────────────

// (extracted — AllergenToggle, RecipeFullForm, RecipeCard, MenuTab)

// ─── Categories Tab ───────────────────────────────────────────────────────────

function CatForm({ data, onChange, allCats, onSave, onCancel, saving, title, excludeId }: {
  data: CatEdit; onChange: (d: CatEdit) => void; allCats: CatNode[]
  onSave: () => void; onCancel: () => void; saving: boolean; title: string; excludeId?: string
}) {
  const set = (k: keyof CatEdit) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ ...data, [k]: e.target.value })

  const parentOptions = allCats.filter(c => c.id !== excludeId && !c.parent_id)

  return (
    <div style={{ padding: 18, backgroundColor: '#0d0d0d', border: `1px solid ${GOLD}33`, borderRadius: 10, marginTop: 8 }}>
      <div style={{ fontSize: 11, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase', marginBottom: 14 }}>{title}</div>

      {/* Names */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
        <Field label="ชื่อ EN *"><input value={data.name} onChange={set('name')} style={inputStyle} placeholder="Coffee" /></Field>
        <Field label="ชื่อ TH"><input value={data.name_th} onChange={set('name_th')} style={inputStyle} placeholder="กาแฟ" /></Field>
        <Field label="ชื่อ LO"><input value={data.name_lo} onChange={set('name_lo')} style={inputStyle} placeholder="ກາເຟ" /></Field>
      </div>

      {/* Icon picker */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 6, letterSpacing: '1px', textTransform: 'uppercase' }}>Icon</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {ICON_OPTIONS.map(ic => (
            <button key={ic} type="button" onClick={() => onChange({ ...data, icon: ic })} style={{
              width: 34, height: 34, borderRadius: 6, border: `1px solid ${data.icon === ic ? GOLD : 'rgba(255,255,255,0.1)'}`,
              backgroundColor: data.icon === ic ? GOLD + '22' : 'transparent',
              fontSize: 18, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>{ic}</button>
          ))}
          <button type="button" onClick={() => onChange({ ...data, icon: '' })} style={{
            width: 34, height: 34, borderRadius: 6, border: `1px solid ${!data.icon ? GOLD : 'rgba(255,255,255,0.1)'}`,
            backgroundColor: !data.icon ? GOLD + '22' : 'transparent',
            fontSize: 11, color: 'rgba(255,255,255,0.55)', cursor: 'pointer',
          }}>ไม่มี</button>
        </div>
        {data.icon && <span style={{ fontSize: 22 }}>{data.icon}</span>}
      </div>

      {/* Color + Sort + Parent */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 14 }}>
        <Field label="สี Badge">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input aria-label="เลือกสี Badge" type="color" value={data.color || '#c9a84c'} onChange={set('color')} style={{ width: 36, height: 32, padding: 2, border: `1px solid ${INPUT_BORDER}`, borderRadius: 4, backgroundColor: '#1a1a1a', cursor: 'pointer' }} />
            <input aria-label="รหัสสี Badge" value={data.color} onChange={set('color')} style={{ ...inputStyle, flex: 1, fontFamily: 'monospace', fontSize: 11 }} placeholder="#c9a84c" />
          </div>
        </Field>
        <Field label="ลำดับ (sort)">
          <input value={data.sort_order} onChange={set('sort_order')} type="number" min="0" style={inputStyle} />
        </Field>
        <Field label="หมวดแม่ (Parent)">
          <select value={data.parent_id} onChange={set('parent_id')} style={{ ...inputStyle, cursor: 'pointer' }}>
            <option value="">— ไม่มี (Root) —</option>
            {parentOptions.map(c => <option key={c.id} value={c.id}>{c.icon ? c.icon + ' ' : ''}{c.name}{c.name_th ? ` (${c.name_th})` : ''}</option>)}
          </select>
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={onSave} disabled={saving} style={btnStyle(GOLD)}>{saving ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        <button onClick={onCancel} style={btnStyle('rgba(255,255,255,0.08)')}>ยกเลิก</button>
      </div>
    </div>
  )
}

function CatRow({ node, siblings, allFlat, depth, onReload, showMsg }: {
  node: CatNode; siblings: CatNode[]; allFlat: CatNode[]
  depth: number; onReload: () => void; showMsg: (text: string, ok?: boolean) => void
}) {
  const [editing,    setEditing]    = useState(false)
  const [addingChild, setAddingChild] = useState(false)
  const [editData,   setEditData]   = useState<CatEdit>({
    name: node.name, name_th: node.name_th ?? '', name_lo: node.name_lo ?? '',
    icon: node.icon ?? '', color: node.color ?? '#c9a84c',
    parent_id: node.parent_id ?? '', sort_order: String(node.sort_order),
  })
  const [newChildData, setNewChildData] = useState<CatEdit>(emptyEditCat())
  const [saving, setSaving] = useState(false)

  const myIdx = siblings.findIndex(s => s.id === node.id)
  const prevSibling = myIdx > 0 ? siblings[myIdx - 1] : null
  const nextSibling = myIdx < siblings.length - 1 ? siblings[myIdx + 1] : null

  const indent = depth * 24

  async function toggleActive(e: React.MouseEvent) {
    e.stopPropagation()
    const { error } = await authClient.rpc('update_category', { p_id: node.id, p_is_active: !node.is_active })
    if (error) { showMsg('บันทึกไม่สำเร็จ: ' + dbErrorText(error)); return }
    onReload()
  }

  async function saveEdit() {
    if (!editData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('update_category', {
      p_id:         node.id,
      p_name:       editData.name,
      p_name_th:    editData.name_th,
      p_name_lo:    editData.name_lo,
      p_icon:       editData.icon,
      p_color:      editData.color,
      p_sort_order: parseInt(editData.sort_order) || 0,
      p_is_active:  node.is_active,
    })
    if (!error) { showMsg('บันทึกสำเร็จ', true); setEditing(false); onReload() }
    else showMsg('บันทึกไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  async function addChild() {
    if (!newChildData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('create_category', {
      p_name:       newChildData.name,
      p_name_th:    newChildData.name_th,
      p_name_lo:    newChildData.name_lo,
      p_icon:       newChildData.icon,
      p_color:      newChildData.color,
      p_parent_id:  node.id,
      p_sort_order: parseInt(newChildData.sort_order) || 0,
    })
    if (!error) { showMsg('เพิ่มหมวดย่อยสำเร็จ', true); setAddingChild(false); setNewChildData(emptyEditCat()); onReload() }
    else showMsg('เพิ่มหมวดย่อยไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  async function deleteCat() {
    if (!confirm(`ลบหมวด "${node.name}"?`)) return
    const { data, error } = await authClient.rpc('delete_category', { p_id: node.id })
    if (data?.ok) { showMsg('ลบสำเร็จ', true); onReload() }
    else showMsg(error ? 'ลบไม่สำเร็จ: ' + dbErrorText(error) : data?.reason ?? 'ลบไม่ได้')
  }

  async function swapSort(other: CatNode) {
    const { error } = await authClient.rpc('swap_category_sort', { p_id_a: node.id, p_id_b: other.id })
    if (error) { showMsg('ย้ายลำดับไม่สำเร็จ: ' + dbErrorText(error)); return }
    onReload()
  }

  const badgeColor = node.color ?? GOLD
  const canDelete = node.menu_count === 0 && (!node.children || node.children.length === 0)

  return (
    <div>
      {/* Row */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        paddingLeft: 12 + indent, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
        backgroundColor: editing ? '#131313' : depth === 0 ? CARD : CARD2,
        border: `1px solid ${editing ? GOLD + '44' : BORDER}`,
        borderRadius: 8, opacity: node.is_active ? 1 : 0.45,
        marginBottom: 4,
      }}>
        {/* Active toggle */}
        <button type="button" role="switch" aria-checked={node.is_active} aria-label={`เปิดใช้หมวด ${node.name}`} onClick={toggleActive} title={node.is_active ? 'ปิด' : 'เปิด'} style={switchButton}>
          <span style={{ display: 'block', width: 30, height: 17, borderRadius: 9, backgroundColor: node.is_active ? GOLD : INPUT_BORDER, transition: 'background .2s' }} />
        </button>

        {/* Icon */}
        {node.icon && <span style={{ fontSize: 18, flexShrink: 0 }}>{node.icon}</span>}

        {/* Names */}
        <div style={{ flex: '1 1 150px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>{node.name}</span>
            <span style={{
              whiteSpace: 'nowrap', fontSize: 11, padding: '1px 8px', borderRadius: 10,
              backgroundColor: badgeColor + '22', color: badgeColor, border: `1px solid ${badgeColor}44`,
            }}>
              {node.menu_count} เมนู
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            {node.name_th && <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{node.name_th}</span>}
            {node.name_lo && <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{node.name_lo}</span>}
          </div>
        </div>

        {/* Color swatch */}
        {node.color && (
          <div style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: node.color, flexShrink: 0 }} title={node.color} />
        )}

        {/* Sort buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
          <button onClick={() => prevSibling && swapSort(prevSibling)} disabled={!prevSibling} style={{ width: 22, height: 16, border: 'none', borderRadius: 3, backgroundColor: prevSibling ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', cursor: prevSibling ? 'pointer' : 'default', color: prevSibling ? '#fff' : 'rgba(255,255,255,0.2)', fontSize: 9, lineHeight: 1 }}>▲</button>
          <button onClick={() => nextSibling && swapSort(nextSibling)} disabled={!nextSibling} style={{ width: 22, height: 16, border: 'none', borderRadius: 3, backgroundColor: nextSibling ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', cursor: nextSibling ? 'pointer' : 'default', color: nextSibling ? '#fff' : 'rgba(255,255,255,0.2)', fontSize: 9, lineHeight: 1 }}>▼</button>
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, marginLeft: 'auto' }}>
        <button onClick={() => { setAddingChild(!addingChild); setEditing(false) }} style={btnStyleSm(GOLD + '18', GOLD)}>+ ย่อย</button>
        <button onClick={() => { setEditing(!editing); setAddingChild(false) }} style={btnStyleSm('rgba(255,255,255,0.08)', 'rgba(255,255,255,0.55)')}>แก้ไข</button>
        {canDelete && (
          <button onClick={deleteCat} style={btnStyleSm(RED + '18', RED)}>ลบ</button>
        )}
        </div>
      </div>

      {/* Edit form */}
      {editing && (
        <div style={{ marginLeft: indent + 12, marginBottom: 8 }}>
          <CatForm
            title={`แก้ไข: ${node.name}`}
            data={editData} onChange={setEditData}
            allCats={allFlat} excludeId={node.id}
            saving={saving} onSave={saveEdit} onCancel={() => setEditing(false)}
          />
        </div>
      )}

      {/* Add child form */}
      {addingChild && (
        <div style={{ marginLeft: indent + 12, marginBottom: 8 }}>
          <CatForm
            title={`+ เพิ่มหมวดย่อยใน: ${node.name}`}
            data={{ ...newChildData, parent_id: node.id }}
            onChange={d => setNewChildData({ ...d, parent_id: node.id })}
            allCats={allFlat}
            saving={saving} onSave={addChild} onCancel={() => setAddingChild(false)}
          />
        </div>
      )}

      {/* Children */}
      {node.children && node.children.length > 0 && (
        <div style={{ marginLeft: indent + 12 }}>
          {node.children.map(child => (
            <CatRow
              key={child.id} node={child} siblings={node.children!}
              allFlat={allFlat} depth={depth + 1} onReload={onReload} showMsg={showMsg}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function CategoriesTab() {
  const [cats,     setCats]     = useState<CatNode[]>([])
  const [allFlat,  setAllFlat]  = useState<CatNode[]>([])
  const [loading,  setLoading]  = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [newData,  setNewData]  = useState<CatEdit>(emptyEditCat())
  const [saving,   setSaving]   = useState(false)
  const [msg,      setMsg]      = useState<Notice | null>(null)

  const [loadErr,  setLoadErr]  = useState('')

  const showMsg = (text: string, ok = false) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500) }

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await authClient.rpc('get_categories_tree')
    setLoadErr(error ? dbErrorText(error) : '')
    if (error) { setLoading(false); return }
    const flat = (data as CatNode[]) ?? []
    setAllFlat(flat)

    // Build tree
    const map = new Map<string, CatNode>()
    flat.forEach(c => map.set(c.id, { ...c, children: [] }))
    const roots: CatNode[] = []
    map.forEach(node => {
      if (node.parent_id && map.has(node.parent_id)) {
        map.get(node.parent_id)!.children!.push(node)
      } else {
        roots.push(node)
      }
    })
    // Sort each level by sort_order
    const sortNodes = (nodes: CatNode[]) => {
      nodes.sort((a, b) => a.sort_order - b.sort_order)
      nodes.forEach(n => n.children && sortNodes(n.children))
    }
    sortNodes(roots)
    setCats(roots)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createRoot() {
    if (!newData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('create_category', {
      p_name:       newData.name,
      p_name_th:    newData.name_th,
      p_name_lo:    newData.name_lo,
      p_icon:       newData.icon,
      p_color:      newData.color,
      p_parent_id:  newData.parent_id || null,
      p_sort_order: parseInt(newData.sort_order) || 0,
    })
    if (!error) { showMsg('เพิ่มหมวดสำเร็จ', true); setShowForm(false); setNewData(emptyEditCat()); await load() }
    else showMsg('เพิ่มหมวดไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  if (loading) return <LoadingSpinner />

  const totalMenus = allFlat.reduce((s, c) => s + c.menu_count, 0)

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase' }}>
            หมวดหมู่ทั้งหมด{!loadErr && ` (${allFlat.length})`}
          </div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 3 }}>
            {!loadErr && `ครอบคลุม ${totalMenus} เมนู`}
          </div>
        </div>
        <button onClick={() => { setShowForm(!showForm); setNewData(emptyEditCat()) }} style={btnStyle(GOLD)}>
          {showForm ? '✕ ปิด' : '+ เพิ่มหมวดหมู่'}
        </button>
      </div>

      <Toast msg={msg} />

      {/* Add root form */}
      {showForm && (
        <div style={{ marginBottom: 20 }}>
          <CatForm
            title="เพิ่มหมวดหมู่ใหม่"
            data={newData} onChange={setNewData}
            allCats={allFlat}
            saving={saving} onSave={createRoot} onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {/* Tree */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {cats.map(root => (
          <CatRow
            key={root.id} node={root} siblings={cats}
            allFlat={allFlat} depth={0} onReload={load} showMsg={showMsg}
          />
        ))}
        {loadErr && <LoadError what="หมวดหมู่" error={loadErr} onRetry={() => void load()} />}
        {!loadErr && cats.length === 0 && (
          <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.55)', padding: 48, fontSize: 14 }}>
            ยังไม่มีหมวดหมู่ — กด “+ เพิ่มหมวดหมู่” เพื่อเริ่ม
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Stock Tab → see components/cafe/StockTab.tsx ─────────────────────────────

// ─── Payment Bank Editor ───────────────────────────────────────────────────────

type BankForm = { name: string; account_number: string; account_name: string; color: string }
const emptyBankForm = (): BankForm => ({ name: '', account_number: '', account_name: '', color: '#1a6cb0' })

function PaymentBankEditor({ banks, onUpdate }: { banks: PaymentBank[]; onUpdate: (b: PaymentBank[]) => void }) {
  const [adding, setAdding] = useState(false)
  const [form,   setForm]   = useState<BankForm>(emptyBankForm())

  function addBank() {
    if (!form.name.trim()) return
    onUpdate([...banks, { ...form, id: Date.now().toString() }])
    setForm(emptyBankForm()); setAdding(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {banks.map(bank => (
        <div key={bank.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', backgroundColor: CARD2, borderRadius: 8, border: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ width: 18, height: 18, borderRadius: 5, backgroundColor: bank.color, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{bank.name}</div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 1 }}>
              {[bank.account_number, bank.account_name].filter(Boolean).join(' · ')}
            </div>
          </div>
          <button onClick={() => onUpdate(banks.filter(b => b.id !== bank.id))}
            style={{ background: 'none', border: 'none', color: 'rgba(255,80,80,0.6)', fontSize: 18, cursor: 'pointer', padding: '2px 4px', lineHeight: 1 }}>×</button>
        </div>
      ))}

      {adding ? (
        <div style={{ padding: 14, backgroundColor: CARD2, borderRadius: 8, border: `1px solid ${BORDER}`, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label="ชื่อธนาคาร">
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={inputStyle} placeholder="BCEL, LDB, KBank..." />
            </Field>
            <Field label="สีปุ่ม">
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input aria-label="เลือกสีปุ่ม" type="color" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                  style={{ width: 36, height: 34, borderRadius: 6, border: `1px solid ${INPUT_BORDER}`, backgroundColor: 'transparent', cursor: 'pointer', padding: 2, flexShrink: 0 }} />
                <input aria-label="รหัสสีปุ่ม" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                  style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 12 }} placeholder="#1a6cb0" />
              </div>
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label="เลขบัญชี">
              <input value={form.account_number} onChange={e => setForm(f => ({ ...f, account_number: e.target.value }))} style={inputStyle} placeholder="001-234-5678" />
            </Field>
            <Field label="ชื่อบัญชี">
              <input value={form.account_name} onChange={e => setForm(f => ({ ...f, account_name: e.target.value }))} style={inputStyle} placeholder="ร้านอาลัน คอฟฟี่" />
            </Field>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={addBank} style={{ ...btnStyle(GOLD), fontSize: 12, padding: '8px 20px' }}>+ เพิ่ม</button>
            <button onClick={() => { setAdding(false); setForm(emptyBankForm()) }}
              style={{ ...btnStyle('rgba(255,255,255,0.07)'), fontSize: 12, padding: '8px 16px', color: 'rgba(255,255,255,0.55)' }}>ยกเลิก</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} style={{
          padding: '9px 0', borderRadius: 8, border: `1px dashed rgba(201,168,76,0.3)`,
          backgroundColor: 'transparent', color: GOLD, fontSize: 13, cursor: 'pointer', fontWeight: 600,
        }}>+ เพิ่มธนาคาร / บัญชีรับโอน</button>
      )}
    </div>
  )
}

// ─── Settings Tab ─────────────────────────────────────────────────────────────

function SettingSection({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div style={{ backgroundColor: CARD, border: `1px solid ${BORDER}`, borderRadius: 12, padding: '20px 24px', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18, paddingBottom: 14, borderBottom: `1px solid ${BORDER}` }}>
        <span style={{ fontSize: 18 }}>{icon}</span>
        <div style={{ fontSize: 12, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase', fontWeight: 600 }}>{title}</div>
      </div>
      {children}
    </div>
  )
}

const switchButton: React.CSSProperties = {
  width: 44, height: 44, padding: 0, border: 'none', background: 'none', cursor: 'pointer', flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
}

function SettingsToggle({ value, onChange, label, sub }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: `1px solid ${BORDER}` }}>
      <div>
        <div style={{ fontSize: 13, color: '#fff' }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>{sub}</div>}
      </div>
      <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} style={switchButton}>
        <span style={{ display: 'block', width: 42, height: 23, borderRadius: 12, position: 'relative', backgroundColor: value ? GOLD : INPUT_BORDER, transition: 'background .2s' }}>
          <span style={{
            position: 'absolute', top: 3, left: value ? 22 : 3, width: 17, height: 17, borderRadius: '50%',
            backgroundColor: '#fff', transition: 'left .2s',
          }} />
        </span>
      </button>
    </div>
  )
}

// ─── Shop costs (ต้นทุนร้าน) → components/cafe/ShopCostSection.tsx, shown in the menu-cost module ─

function SettingsTab() {
  const [settings,       setSettings]       = useState<FullSettings>({ ...DEFAULT_SETTINGS })
  const [stored,         setStored]         = useState<FullSettings>({ ...DEFAULT_SETTINGS })
  useUnsaved(SAVABLE_SETTING_KEYS.some(k => settings[k] !== stored[k]))
  const [loading,        setLoading]        = useState(true)
  const [loadError,      setLoadError]      = useState(false)
  const [saving,         setSaving]         = useState(false)
  const [saved,          setSaved]          = useState(false)
  const [saveError,      setSaveError]      = useState<string | null>(null)
  const [importPreview,  setImportPreview]  = useState<Record<string, string> | null>(null)
  const [importError,    setImportError]    = useState<string | null>(null)
  const [importing,      setImporting]      = useState(false)
  const [costsImported,  setCostsImported]  = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // On a failed load the form would hold defaults, and saving would overwrite the real settings with them.
  function loadSettings() {
    setLoading(true); setLoadError(false)
    supabase.rpc('get_site_settings').then(({ data, error }) => {
      if (error || !data || typeof data !== 'object') {
        setLoadError(true)
      } else {
        // Drop null/undefined (so they don't overwrite string defaults), secrets, and unknown keys
        const cleaned = Object.fromEntries(
          Object.entries(data as Record<string, unknown>).filter(([k, v]) => v !== null && v !== undefined && isSavableKey(k))
        )
        // Until the shop has saved a value, start from what this device was using
        for (const k of Object.keys(SHOP_DEVICE_KEYS)) {
          if (k in cleaned) continue
          const v = readDeviceShopSetting(k)
          if (v === null) continue
          // VND = 1 kip was the old wrong built-in rate, not something the shop chose
          cleaned[k] = k === 'exchange_rates'
            ? JSON.stringify({ ...parseRates(v), ...(parseRates(v).VND === 1 ? { VND: DEFAULT_RATES.VND } : {}) })
            : v
        }
        setSettings(s => ({ ...s, ...cleaned }))
        setStored(s => ({ ...s, ...cleaned }))
      }
      setLoading(false)
    }, () => { setLoadError(true); setLoading(false) })
  }

  useEffect(() => { loadSettings() }, [])

  // The ต้นทุนเมนู tab holds the costs it loaded earlier; reload so it can't save them back over the import.
  // Here and not in confirmImport: only after drawing is it known what is still unsaved, here or on another tab.
  useEffect(() => {
    if (!costsImported) return
    setCostsImported(false)
    if (mayLeave()) window.location.reload()
  }, [costsImported])

  // Writes the given keys as the signed-in user (both RPCs are owner-only); returns the keys that failed
  // and the first error message (an RPC error doesn't throw).
  async function writeSettings(entries: [string, string][]): Promise<{ failed: string[]; reason: string }> {
    const results = await Promise.all(
      entries.map(([k, v]) => authClient.rpc(
        PAYMENT_SETTING_KEYS.includes(k) ? 'update_payment_setting' : 'update_site_setting',
        { p_key: k, p_value: v },
      ))
    )
    return {
      failed: entries.filter((_, i) => results[i].error).map(([k]) => k),
      reason: results.flatMap(r => r.error ? [dbErrorText(r.error)] : [])[0] ?? '',
    }
  }

  async function saveAll() {
    setSaving(true); setSaved(false); setSaveError(null); setImportError(null)
    try {
      const { failed, reason } = await writeSettings(SAVABLE_SETTING_KEYS.map(k => [k, String(settings[k] ?? '')]))
      if (failed.length) { setSaveError(`บันทึกไม่สำเร็จ ${failed.length} รายการ (${reason}): ${failed.join(', ')}`); return }
      setStored(settings)
      markSaved()
      applyShopSettingsToDevice(settings)
      const { logAccountEvent } = await import('@/lib/account-events')
      await logAccountEvent('shop_settings_updated' as never, 'Shop settings updated').catch(() => {})
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch {
      setSaveError('บันทึกไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setSaving(false)
    }
  }

  async function exportSettings() {
    const date = new Date().toISOString().slice(0, 10)
    const { data, error } = await supabase.rpc('get_site_settings')
    if (error || !data || typeof data !== 'object') { setImportError('Export ไม่สำเร็จ — โหลดต้นทุนร้านไม่ได้'); return }
    const d = data as Record<string, unknown>
    const costs = Object.fromEntries(COST_KEYS.filter(k => d[k] !== null && d[k] !== undefined).map(k => [k, String(d[k])]))
    const exportable = { ...Object.fromEntries(SAVABLE_SETTING_KEYS.map(k => [k, settings[k]])), ...costs }
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url; a.download = `alan-cafe-settings-${date}.json`; a.click()
    URL.revokeObjectURL(url)
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const parsed = JSON.parse(ev.target?.result as string)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          setImportPreview(null); setImportError('ไฟล์ไม่ถูกต้อง — ต้องเป็น JSON object'); return
        }
        const preview: Record<string, string> = {}
        const skipped: string[] = []
        for (const [k, v] of Object.entries(parsed)) {
          if (isBackupKey(k)) preview[k] = String(v ?? '')
          else skipped.push(k)
        }
        const skippedMsg = skipped.length
          ? `ข้าม ${skipped.length} รายการที่นำเข้าจากหน้านี้ไม่ได้ (token/ความลับ หรือไม่รู้จัก): ${skipped.join(', ')}`
          : null
        if (Object.keys(preview).length === 0) {
          setImportPreview(null)
          setImportError(`ไม่มีรายการที่นำเข้าได้${skippedMsg ? ` — ${skippedMsg}` : ''}`)
          return
        }
        setImportPreview(preview)
        setImportError(skippedMsg)
      } catch {
        setImportPreview(null); setImportError('JSON ไม่ถูกต้อง — ไม่สามารถอ่านไฟล์ได้')
      }
    }
    reader.readAsText(file)
  }

  async function confirmImport() {
    if (!importPreview) return
    setImporting(true); setSaved(false); setSaveError(null); setImportError(null)
    try {
      const { failed, reason } = await writeSettings(Object.entries(importPreview))
      const applied = Object.fromEntries(Object.entries(importPreview).filter(([k]) => !failed.includes(k) && isSavableKey(k)))
      setSettings(s => ({ ...s, ...(applied as Partial<FullSettings>) }))
      setStored(s => ({ ...s, ...(applied as Partial<FullSettings>) }))
      applyShopSettingsToDevice(applied)
      setImportPreview(null)
      if (failed.length) { setImportError(`นำเข้าไม่สำเร็จ ${failed.length} รายการ (${reason}): ${failed.join(', ')}`); return }
      if (Object.keys(importPreview).some(k => (COST_KEYS as string[]).includes(k))) { markSaved(); setCostsImported(true) }
      markSaved()
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch {
      setImportError('นำเข้าไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setImporting(false)
    }
  }

  const set = (k: keyof FullSettings) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setSettings(s => ({ ...s, [k]: e.target.value }))

  const secretElsewhere = (
    <div style={{ ...inputStyle, color: 'rgba(255,255,255,0.6)', fontSize: 12, lineHeight: 1.5 }}>
      ตั้งค่าที่อื่น — token เป็นข้อมูลลับ จึงไม่แสดงและแก้ไขในหน้านี้
    </div>
  )

  const toggle = (k: keyof FullSettings) => (v: boolean) =>
    setSettings(s => ({ ...s, [k]: v ? 'true' : 'false' }))

  const isOn = (k: keyof FullSettings) => settings[k] === 'true'

  // open_days as string[]
  let openDays: string[] = []
  try { openDays = JSON.parse(settings.open_days || '[]') } catch { openDays = [] }
  const toggleDay = (d: string) => {
    const next = openDays.includes(d) ? openDays.filter(x => x !== d) : [...openDays, d]
    setSettings(s => ({ ...s, open_days: JSON.stringify(next) }))
  }

  // payment_banks as PaymentBank[]
  let payBanks: PaymentBank[] = []
  try { payBanks = JSON.parse(settings.payment_banks || '[]') } catch { payBanks = [] }
  const updateBanks = (next: PaymentBank[]) =>
    setSettings(s => ({ ...s, payment_banks: JSON.stringify(next) }))

  if (loading) return <LoadingSpinner />

  if (loadError) return (
    <div role="alert" style={{ maxWidth: 700, padding: '20px 16px', backgroundColor: CARD, border: `1px solid ${RED}33`, borderRadius: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: '1 1 120px', color: RED, fontSize: 14, fontWeight: 600 }}>โหลดการตั้งค่าไม่สำเร็จ</div>
      <button onClick={loadSettings} style={btnStyleSm(GOLD + '22', GOLD)}>ลองใหม่</button>
    </div>
  )

  return (
    <div style={{ maxWidth: 700 }}>
      <style>{`
        .settings-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .settings-grid-gps { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: flex-end; }
        @media (max-width: 560px) {
          .settings-grid-2 { grid-template-columns: 1fr; }
          .settings-grid-gps { grid-template-columns: 1fr 1fr; }
          .settings-grid-gps > button { grid-column: 1 / -1; }
        }
      `}</style>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', lineHeight: 1.6 }}>
          ทุกอย่างที่หน้าขาย ใบเสร็จ และจอคิวใช้ อยู่ในหน้านี้ที่เดียว / ต้นทุนร้าน (ค่าแก้ว น้ำแข็ง ค่าเช่า) ย้ายไปอยู่ที่ <a href="/cafe?tab=recipe-cost" style={{ color: GOLD }}>ต้นทุนเมนู</a>
        </div>
      </div>

      {/* ── Export / Import bar ── */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20, padding: '12px 16px', backgroundColor: CARD, borderRadius: 10, border: `1px solid ${BORDER}` }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>สำรองข้อมูลตั้งค่า</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>เก็บการตั้งค่าทั้งหมดเป็นไฟล์ แล้วนำกลับมาใช้ได้</div>
        </div>
        <button onClick={exportSettings} style={btnStyleSm(GOLD + '22', GOLD)}>⬇ ดาวน์โหลดไฟล์สำรอง</button>
        <button onClick={() => fileRef.current?.click()} disabled={importing || saving} style={btnStyleSm('rgba(255,255,255,0.08)', 'rgba(255,255,255,0.65)')}>⬆ ใช้ไฟล์สำรอง</button>
        <input ref={fileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportFile} />
      </div>

      {/* ── Import error ── */}
      {importError && (
        <div style={{ marginBottom: 16, padding: '10px 14px', backgroundColor: RED + '12', border: `1px solid ${RED}33`, borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: RED }}>
          {importError}
          <button onClick={() => setImportError(null)} style={{ background: 'none', border: 'none', color: RED, cursor: 'pointer', fontSize: 18, lineHeight: 1 }}>✕</button>
        </div>
      )}

      {/* ── Import preview ── */}
      {importPreview && (
        <div style={{ marginBottom: 20, backgroundColor: CARD, border: `1px solid ${GOLD}33`, borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${BORDER}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: 13, fontWeight: 700, color: GOLD }}>ตัวอย่างข้อมูลที่จะนำเข้า</span>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginLeft: 8 }}>{Object.keys(importPreview).length} รายการ</span>
              <span style={{ fontSize: 11, color: ORANGE, marginLeft: 8 }}>
                ({Object.entries(importPreview).filter(([k, v]) => v !== settings[k as keyof FullSettings]).length} รายการเปลี่ยน)
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={confirmImport} disabled={importing || saving} style={{ ...btnStyleSm(GOLD, BLACK), fontWeight: 700 }}>
                {importing ? 'กำลังบันทึก...' : '✓ ยืนยันนำเข้า'}
              </button>
              <button onClick={() => setImportPreview(null)} style={btnStyleSm('rgba(255,255,255,0.07)', 'rgba(255,255,255,0.55)')}>ยกเลิก</button>
            </div>
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', padding: '6px 0' }}>
            {Object.entries(importPreview).map(([k, v]) => {
              const changed = v !== String(settings[k as keyof FullSettings] ?? '')
              return (
                <div key={k} style={{ display: 'grid', gridTemplateColumns: '220px 1fr 50px', gap: 8, padding: '5px 16px', borderBottom: `1px solid rgba(255,255,255,0.04)`, fontSize: 12 }}>
                  <span style={{ color: GOLD, fontFamily: 'monospace', fontSize: 11 }}>{k}</span>
                  <span style={{ color: changed ? '#fff' : 'rgba(255,255,255,0.55)', wordBreak: 'break-all' }}>{v || '(ว่าง)'}</span>
                  {changed && <span style={{ color: ORANGE, fontSize: 10, fontWeight: 700, textAlign: 'right' }}>เปลี่ยน</span>}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 1. ข้อมูลร้าน ── */}
      <SettingSection icon="🏪" title="ข้อมูลร้าน (ขึ้นบนใบเสร็จ)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="ชื่อร้าน"><input value={settings.shop_name} onChange={set('shop_name')} style={inputStyle} placeholder="Alan Coffee & Travel" /></Field>
          <Field label="ที่อยู่">
            <textarea value={settings.shop_address} onChange={set('shop_address')} style={{ ...inputStyle, height: 56, resize: 'vertical' as const }} placeholder="บ้าน... เมือง... แขวงอัตตะปือ" />
          </Field>
          <div className="settings-grid-2">
            <Field label="เบอร์โทรศัพท์"><input value={settings.shop_phone} onChange={set('shop_phone')} style={inputStyle} placeholder="020-xxx-xxx" /></Field>
            <Field label="Line ID"><input value={settings.shop_line} onChange={set('shop_line')} style={inputStyle} placeholder="@alancoffee" /></Field>
          </div>
          <Field label="Facebook"><input value={settings.shop_facebook} onChange={set('shop_facebook')} style={inputStyle} placeholder="AlanCoffeeTravel" /></Field>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
            ถ้าไม่ได้ตั้ง QR ชำระเงิน ใบเสร็จจะพิมพ์ QR ของ Line หรือ Facebook แทน
          </div>
        </div>
      </SettingSection>

      {/* ── 2. ใบเสร็จ ── */}
      <SettingSection icon="🧾" title="ใบเสร็จ">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="ข้อความท้ายใบเสร็จ">
            <textarea value={settings.receipt_footer} onChange={set('receipt_footer')} rows={2} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="Thank you for visiting" />
          </Field>
          <div style={{ maxWidth: 160 }}>
            <Field label="VAT (%)">
              <input value={settings.vat_percent} onChange={set('vat_percent')} type="number" min="0" max="100" step="0.1" style={inputStyle} placeholder="0 = ไม่มี VAT" />
            </Field>
          </div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
            VAT คิดรวมอยู่ในราคาแล้ว (ใบเสร็จแสดงยอด VAT แยกให้ดู ไม่บวกเพิ่ม)
          </div>
          <Field label="บิลที่มีส่วนลด: ปัดยอดสุทธิลงเป็นหลัก">
            <select value={settings.discount_round_step} onChange={set('discount_round_step')} style={{ ...inputStyle, cursor: 'pointer', maxWidth: 340 }}>
              <option value="1000">1,000 กีบ (105,000 ลด 5% = 99,000)</option>
              <option value="500">500 กีบ (105,000 ลด 5% = 99,500)</option>
            </select>
          </Field>

          <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', marginTop: 8 }}>รูปแบบใบเสร็จ (ใช้ทุกเครื่อง)</div>
          <div>
            <SettingsToggle value={isOn('receipt_show_logo')}        onChange={toggle('receipt_show_logo')}        label="ชื่อร้าน" sub="พิมพ์ชื่อร้านตัวใหญ่ที่หัวใบเสร็จ" />
            <SettingsToggle value={isOn('receipt_show_receipt_num')} onChange={toggle('receipt_show_receipt_num')} label="เลขใบเสร็จ" />
            <SettingsToggle value={isOn('receipt_show_staff')}       onChange={toggle('receipt_show_staff')}       label="ชื่อพนักงาน" sub="ชื่อคนที่ใส่ PIN เข้างานในหน้าขายตอนขาย" />
            <SettingsToggle value={isOn('receipt_show_queue_large')} onChange={toggle('receipt_show_queue_large')} label="เลขคิวตัวใหญ่" />
            <SettingsToggle value={isOn('receipt_show_item_price')}  onChange={toggle('receipt_show_item_price')}  label="ราคาต่อรายการ" />
          </div>
          <Field label="ข้อความพิเศษบรรทัดที่ 1 (เว้นว่าง = ไม่พิมพ์)">
            <input value={settings.receipt_extra_line_1} onChange={set('receipt_extra_line_1')} style={inputStyle} maxLength={48} />
          </Field>
          <Field label="ข้อความพิเศษบรรทัดที่ 2">
            <input value={settings.receipt_extra_line_2} onChange={set('receipt_extra_line_2')} style={inputStyle} maxLength={48} />
          </Field>
          <Field label={`บรรทัดว่างท้ายใบเสร็จ: ${settings.receipt_blank_lines}`}>
            <input type="range" min={1} max={10} value={parseInt(settings.receipt_blank_lines, 10) || 4}
              onChange={set('receipt_blank_lines')} style={{ width: '100%', maxWidth: 320, accentColor: GOLD }} />
          </Field>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
            เครื่อง POS แต่ละเครื่องจะใช้รูปแบบใหม่เมื่อเปิดหน้าขายครั้งถัดไป (ต้องต่ออินเทอร์เน็ต) / ดูตัวอย่างใบเสร็จ เครื่องพิมพ์ ขนาดกระดาษ และพิมพ์อัตโนมัติ ตั้งแยกที่แต่ละเครื่อง: หน้าขาย → ⚙️
          </div>
        </div>
      </SettingSection>

      {/* ── ส่วนลด VIP: its own page and save button (owner only, 070) ── */}
      <SettingSection icon="👑" title="ส่วนลด VIP">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', lineHeight: 1.6 }}>ส่วนลดที่ลูกค้า Silver / Gold / Platinum ได้อัตโนมัติตอนคิดเงิน (แก้ได้เฉพาะเจ้าของร้าน)</div>
          <Link className="cafe-tap" href="/shop/settings/loyalty" style={{ padding: '10px 18px', borderRadius: 10, border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>ตั้งส่วนลด VIP →</Link>
        </div>
      </SettingSection>

      {/* ── อัตราแลกเปลี่ยน ── */}
      <SettingSection icon="💱" title="อัตราแลกเปลี่ยน">
        <CurrencySection
          rates={parseRates(settings.exchange_rates)}
          display={parseDisplayCurrencies(settings.display_currencies)}
          onRates={r => setSettings(s => ({ ...s, exchange_rates: JSON.stringify(r) }))}
          onDisplay={d => setSettings(s => ({ ...s, display_currencies: JSON.stringify(d) }))}
        />
      </SettingSection>

      {/* Not read by any screen yet (hours, email, Instagram, TH/LO names) — hidden, values kept */}
      {HIDDEN_UNTIL_FIXED && (<>
      <SettingSection icon="🏪" title="ข้อมูลร้านเพิ่มเติม">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <Field label="ชื่อร้าน TH"><input value={settings.shop_name_th} onChange={set('shop_name_th')} style={inputStyle} /></Field>
            <Field label="ชื่อร้าน LO"><input value={settings.shop_name_lo} onChange={set('shop_name_lo')} style={inputStyle} /></Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="อีเมล"><input value={settings.shop_email} onChange={set('shop_email')} type="email" style={inputStyle} placeholder="cafe@example.com" /></Field>
            <Field label="Instagram"><input value={settings.shop_instagram} onChange={set('shop_instagram')} style={inputStyle} placeholder="@alancoffee" /></Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, alignItems: 'end' }}>
            <Field label="เวลาเปิด"><input type="time" value={settings.open_time}  onChange={set('open_time')}  style={inputStyle} /></Field>
            <Field label="เวลาปิด"> <input type="time" value={settings.close_time} onChange={set('close_time')} style={inputStyle} /></Field>
            <div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 6, letterSpacing: '1px', textTransform: 'uppercase' }}>วันที่เปิด</div>
              <div style={{ display: 'flex', gap: 5 }}>
                {DAYS_OF_WEEK.map(d => {
                  const on = openDays.includes(d.key)
                  return (
                    <button key={d.key} type="button" onClick={() => toggleDay(d.key)} style={{
                      width: 36, height: 36, borderRadius: 8, border: `1px solid ${on ? GOLD : 'rgba(255,255,255,0.12)'}`,
                      backgroundColor: on ? GOLD + '22' : 'transparent',
                      color: on ? GOLD : 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: on ? 700 : 400, cursor: 'pointer',
                    }}>{d.label}</button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </SettingSection>

      {/* ── 2. การเงิน ── */}
      <SettingSection icon="💰" title="ตั้งค่าการเงิน">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="สกุลเงินหลัก">
              <select value={settings.currency_primary} onChange={set('currency_primary')} style={{ ...inputStyle, cursor: 'pointer' }}>
                <option value="LAK">LAK — กีบลาว</option>
                <option value="THB">THB — บาทไทย</option>
                <option value="USD">USD — ดอลลาร์</option>
              </select>
            </Field>
            <Field label="สกุลเงินรอง">
              <select value={settings.currency_secondary} onChange={set('currency_secondary')} style={{ ...inputStyle, cursor: 'pointer' }}>
                <option value="">— ไม่มี —</option>
                <option value="LAK">LAK — กีบลาว</option>
                <option value="THB">THB — บาทไทย</option>
                <option value="USD">USD — ดอลลาร์</option>
              </select>
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 140px', gap: 10 }}>
            <Field label="Service Charge (%)">
              <input value={settings.service_charge_percent} onChange={set('service_charge_percent')} type="number" min="0" max="100" step="0.1" style={inputStyle} placeholder="0 = ไม่มี" />
            </Field>
          </div>
        </div>
      </SettingSection>

      {/* ── 3. จอ TV ── */}
      <SettingSection icon="📺" title="ตั้งค่าจอ TV / คิว">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Queue Display Mode">
            <select value={settings.queue_display_mode} onChange={set('queue_display_mode')} style={{ ...inputStyle, cursor: 'pointer' }}>
              <option value="standard">Standard — แสดงคิวปกติ</option>
              <option value="compact">Compact — แสดงเยอะขึ้น</option>
              <option value="large">Large — ตัวใหญ่</option>
            </select>
          </Field>
          <Field label="Main Ticker Text">
            <textarea value={settings.ticker_text} onChange={set('ticker_text')} rows={3} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="ข้อความวิ่งหลัก..." />
          </Field>
        </div>
      </SettingSection>

      {/* LINE (service closed), Telegram (token unreadable) and AI toggle (no effect) are hidden until fixed */}
      {/* ── 4. แจ้งเตือน ── */}
      <SettingSection icon="🔔" title="ตั้งค่าแจ้งเตือน (Line)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ padding: '10px 12px', backgroundColor: CARD2, borderRadius: 8, fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1.7 }}>
            ใช้ Line Notify Token จาก <span style={{ color: GOLD }}>notify-bot.line.me</span> เพื่อรับแจ้งเตือนใน Line
          </div>
          <div>
            <SettingsToggle
              value={isOn('low_stock_alert_enabled')}
              onChange={toggle('low_stock_alert_enabled')}
              label="แจ้งเตือนสต็อกใกล้หมด"
              sub="ส่ง Line เมื่อวัตถุดิบเหลือน้อยกว่าที่ตั้งไว้ในช่อง “สั่งเพิ่มเมื่อเหลือ”"
            />
            <div style={{ marginTop: 10 }}>
              <Field label="Line Token — สต็อก">{secretElsewhere}</Field>
            </div>
          </div>
          <div>
            <SettingsToggle
              value={isOn('daily_report_enabled')}
              onChange={toggle('daily_report_enabled')}
              label="รายงานประจำวัน"
              sub="ส่งสรุปยอดขายทุกคืน 22:00"
            />
            <div style={{ marginTop: 10 }}>
              <Field label="Line Token — รายงาน">{secretElsewhere}</Field>
            </div>
          </div>
        </div>
      </SettingSection>

      {/* ── 5. Telegram ── */}
      <SettingSection icon="✈️" title="แจ้งเตือน Telegram">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ padding: '10px 12px', backgroundColor: CARD2, borderRadius: 8, fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1.7 }}>
            สร้าง Bot ที่ <span style={{ color: GOLD }}>@BotFather</span> → คัดลอก Token → หา Chat ID ด้วย <span style={{ color: GOLD }}>@userinfobot</span>
          </div>

          <SettingsToggle
            value={isOn('telegram_enabled')}
            onChange={toggle('telegram_enabled')}
            label="เปิดใช้งาน Telegram"
            sub="เปิด/ปิดการแจ้งเตือนทั้งหมด"
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Bot Token">{secretElsewhere}</Field>
            <Field label="Chat ID">
              <input value={settings.telegram_chat_id} onChange={set('telegram_chat_id')}
                style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 11 }} placeholder="-1001234567890" />
            </Field>
          </div>

          <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: 14 }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 10 }}>เลือกการแจ้งเตือน</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <SettingsToggle
                value={isOn('telegram_notify_low_stock')}
                onChange={toggle('telegram_notify_low_stock')}
                label="⚠️ สต็อกใกล้หมด"
                sub="แจ้งเตือนเมื่อวัตถุดิบเหลือน้อยกว่าที่ตั้งไว้ในช่อง “สั่งเพิ่มเมื่อเหลือ”"
              />
              <SettingsToggle
                value={isOn('telegram_notify_daily_report')}
                onChange={toggle('telegram_notify_daily_report')}
                label="📊 รายงานประจำวัน"
                sub="สรุปยอดขายทุกคืน 22:00 (เวลาลาว)"
              />
              <SettingsToggle
                value={isOn('telegram_notify_large_order')}
                onChange={toggle('telegram_notify_large_order')}
                label="🎉 ออเดอร์ใหญ่"
                sub="แจ้งเมื่อออเดอร์เกินยอดที่กำหนด"
              />
            </div>
          </div>

          {isOn('telegram_notify_large_order') && (
            <Field label="ยอดขั้นต่ำสำหรับออเดอร์ใหญ่ (LAK)">
              <MoneyInput
                value={settings.telegram_large_order_threshold}
                onChange={raw => setSettings(s => ({ ...s, telegram_large_order_threshold: raw }))}
                placeholder="500000"
                style={inputStyle}
              />
            </Field>
          )}
        </div>
      </SettingSection>

      {/* ── 6. AI Analyst ── */}
      <SettingSection icon="🤖" title="AI Analyst">
        <SettingsToggle
          value={isOn('ai_analyst_enabled')}
          onChange={toggle('ai_analyst_enabled')}
          label="เปิดใช้งาน AI Analyst"
          sub="วิเคราะห์ยอดขาย, แนะนำเมนู, คาดการณ์สต็อก"
        />
        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            'วิเคราะห์ยอดขายรายวัน / รายสัปดาห์ / รายเดือน',
            'แนะนำเมนูที่ควรโปรโมทหรือปรับราคา',
            'คาดการณ์ปริมาณวัตถุดิบที่ต้องสั่ง',
            'ตรวจจับ anomaly ยอดขายผิดปกติ',
            'รายงานเมนูที่กำไรต่ำและแนะนำการปรับต้นทุน',
          ].map(feat => (
            <div key={feat} style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: isOn('ai_analyst_enabled') ? 1 : 0.35 }}>
              <div style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: GOLD, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>{feat}</span>
            </div>
          ))}
        </div>
        {isOn('ai_analyst_enabled') && (
          <div style={{ marginTop: 14, padding: '10px 14px', backgroundColor: GOLD + '12', border: `1px solid ${GOLD}22`, borderRadius: 8, fontSize: 11, color: GOLD }}>
            AI Analyst เปิดใช้งานแล้ว — ดูผลวิเคราะห์ได้ในหน้า “ภาพรวมวันนี้”
          </div>
        )}
      </SettingSection>
      </>)}

      <SettingSection icon="📱" title="QR รับเงินในหน้า POS">
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 12, lineHeight: 1.6 }}>
          POS จะทำ QR จากเลขนี้ตรงๆ ไม่ใช่ QR ที่ธนาคารออกให้ แอปธนาคารบางแอปอาจสแกนจ่ายไม่ได้ ลองสแกนด้วยมือถือก่อนใช้จริง ถ้าไม่ได้ให้เว้นว่าง แล้วใช้ป้าย QR ของธนาคาร
        </div>
        <div className="settings-grid-2">
          <Field label="เลขบัญชี"><input value={settings.qr_payment_number} onChange={set('qr_payment_number')} maxLength={40} style={inputStyle} placeholder="เลขบัญชีของร้าน" /></Field>
          <Field label="ชื่อบัญชี"><input value={settings.qr_payment_name} onChange={set('qr_payment_name')} style={inputStyle} placeholder="ALAN COFFEE" /></Field>
        </div>
      </SettingSection>

      <SettingSection icon="💳" title="วิธีชำระเงิน / ธนาคารรับโอน">
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 12, lineHeight: 1.6 }}>
          ธนาคารที่เพิ่มจะแสดงเป็นปุ่มให้เลือกในหน้า POS เมื่อลูกค้าโอนเงิน
        </div>
        <PaymentBankEditor banks={payBanks} onUpdate={updateBanks} />
      </SettingSection>

      <SettingSection icon="📺" title="จอคิว TV">
        <Field label="ข้อความวิ่งบนจอคิว">
          <textarea value={settings.queue_ticker_text} onChange={set('queue_ticker_text')} rows={3} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="ว่างไว้ = ใช้ข้อความเริ่มต้น" />
        </Field>
      </SettingSection>

      <SettingSection icon="📍" title="ตำแหน่งร้าน (สำหรับตรวจสอบ GPS พนักงาน)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="settings-grid-gps">
            <Field label="Latitude">
              <input value={settings.shop_lat} onChange={set('shop_lat')} placeholder="18.7883" style={inputStyle} />
            </Field>
            <Field label="Longitude">
              <input value={settings.shop_lng} onChange={set('shop_lng')} placeholder="102.9979" style={inputStyle} />
            </Field>
            <button
              onClick={() => {
                if (!navigator.geolocation) return
                navigator.geolocation.getCurrentPosition(pos => {
                  setSettings(s => ({
                    ...s,
                    shop_lat: String(pos.coords.latitude),
                    shop_lng: String(pos.coords.longitude),
                  }))
                })
              }}
              style={{ padding: '9px 14px', borderRadius: 8, border: `1px solid ${GOLD}44`,
                cursor: 'pointer', backgroundColor: `${GOLD}12`, color: GOLD, fontSize: 12,
                fontWeight: 600, whiteSpace: 'nowrap', marginBottom: 0 }}>
              📍 ตำแหน่งปัจจุบัน
            </button>
          </div>
          {settings.shop_lat && settings.shop_lng && (
            <div style={{ borderRadius: 10, overflow: 'hidden', border: `1px solid ${BORDER}` }}>
              <iframe
                width="100%"
                height="200"
                frameBorder="0"
                style={{ display: 'block' }}
                src={`https://maps.google.com/maps?q=${settings.shop_lat},${settings.shop_lng}&z=16&output=embed`}
                allowFullScreen
              />
            </div>
          )}
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1.6 }}>
            พิกัดนี้จะใช้คำนวณระยะห่างเมื่อพนักงาน clock-in ถ้าห่างเกิน 200 เมตรจะแจ้งเตือน
          </div>
        </div>
      </SettingSection>


      {/* ── Save button ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 8, marginBottom: 24 }}>
        <button onClick={saveAll} disabled={saving || importing} style={{
          ...btnStyle(GOLD), fontSize: 14, padding: '12px 32px',
          boxShadow: `0 0 20px ${GOLD}22`,
        }}>
          {saving ? 'กำลังบันทึก...' : 'บันทึกทั้งหมด'}
        </button>
        {saved && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: GREEN, fontSize: 13, fontWeight: 600, animation: 'fadeIn .3s' }}>
            <span style={{ fontSize: 16 }}>✓</span> บันทึกแล้ว
          </div>
        )}
        {saveError && (
          <div role="alert" style={{ color: RED, fontSize: 13, fontWeight: 600 }}>{saveError}</div>
        )}
      </div>

      {/* ── Quick links ── */}
      <div style={{ backgroundColor: CARD, border: `1px solid ${BORDER}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 12, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase', marginBottom: 14, fontWeight: 600 }}>ลิงก์ด่วน</div>
        {[
          { href: '/pos',   label: 'หน้า POS',      sub: 'รับออเดอร์และชำระเงิน' },
          { href: '/queue', label: 'จอ TV คิว',     sub: 'แสดงคิวกำลังทำ / รับได้แล้ว' },
          { href: '/',      label: 'หน้าหลักเว็บ', sub: 'Alan Coffee & Travel' },
        ].map(link => (
          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', backgroundColor: CARD2, border: '1px solid rgba(255,255,255,0.07)', borderRadius: 8, textDecoration: 'none', marginBottom: 8 }}>
            <div>
              <div style={{ fontSize: 14, color: GOLD, fontWeight: 600 }}>{link.label}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>{link.sub}</div>
            </div>
            <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 16 }}>→</span>
          </a>
        ))}
      </div>
    </div>
  )
}

// ─── Staff Tab → see components/cafe/StaffTab.tsx ─────────────────────────────

// ─── CustomersTab → see components/cafe/CustomersTab.tsx ──────────────────────


// CustomersTab extracted to components/cafe/CustomersTab.tsx

// ─── Finance Tab → see components/cafe/FinanceTab.tsx ──────────────────────────

// ─── Main Layout ──────────────────────────────────────────────────────────────

// ─── AI Tab ───────────────────────────────────────────────────────────────────

type AlanInsight = {
  id: string; date: string; type: string
  priority: 'high' | 'medium' | 'low'
  observation: string; recommendation: string
  required_investment: number; expected_outcome: string | null
  action_steps: string[]; status: string; created_at: string
}

type AlanQuest = {
  id: string; type: 'daily' | 'weekly' | 'special'
  category: 'inventory' | 'marketing' | 'upsell' | 'customer' | 'staff' | 'cost'
  title: string; description: string
  action_steps: string[]
  estimated_reward_lak: number; estimated_outcome: string | null
  required_investment_lak: number
  difficulty: 'easy' | 'medium' | 'hard'
  expires_at: string | null; status: string
  accepted_at: string | null; completed_at: string | null
  actual_outcome_lak: number | null; created_at: string
}

// Markdown inline renderer — bold (**text**) support
function renderInlineMd(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**')
          ? <strong key={i} style={{ fontWeight: 700, color: '#fff' }}>{p.slice(2, -2)}</strong>
          : <span key={i}>{p}</span>
      )}
    </>
  )
}

// Block-level markdown renderer — headers, bullets, numbered lists
function renderMdContent(text: string) {
  return text.split('\n').map((line, i) => {
    const num = line.match(/^(\d+)\.\s(.+)$/)
    if (num) return (
      <div key={i} style={{ display: 'flex', gap: 8, marginLeft: 4, marginBottom: 2 }}>
        <span style={{ color: GOLD, minWidth: 22, flexShrink: 0 }}>{num[1]}.</span>
        <span>{renderInlineMd(num[2])}</span>
      </div>
    )
    if (line.startsWith('- ') || line.startsWith('* ')) return (
      <div key={i} style={{ display: 'flex', gap: 8, marginLeft: 4, marginBottom: 2 }}>
        <span style={{ color: GOLD, flexShrink: 0 }}>•</span>
        <span>{renderInlineMd(line.slice(2))}</span>
      </div>
    )
    if (line.startsWith('### ')) return (
      <div key={i} style={{ fontWeight: 700, color: GOLD, marginTop: 10, marginBottom: 4, fontSize: 13 }}>
        {renderInlineMd(line.slice(4))}
      </div>
    )
    if (line.startsWith('## ')) return (
      <div key={i} style={{ fontWeight: 700, color: GOLD, marginTop: 12, marginBottom: 5, fontSize: 14 }}>
        {renderInlineMd(line.slice(3))}
      </div>
    )
    if (line.trim() === '') return <div key={i} style={{ height: 5 }} />
    return <div key={i} style={{ marginBottom: 1 }}>{renderInlineMd(line)}</div>
  })
}

// ─── AlertsSection ────────────────────────────────────────────────────────────

const SEV_COLOR: Record<string, string> = { critical: '#ff2020', high: '#ff4d4d', medium: '#ff9933', low: '#4cba7f' }
const SEV_LABEL: Record<string, string> = { critical: 'วิกฤต', high: 'สูง', medium: 'กลาง', low: 'ต่ำ' }

function AlertsSection() {
  const [alerts,    setAlerts]    = useState<Alert[]>([])
  const [loading,   setLoading]   = useState(true)
  const [showAll,   setShowAll]   = useState(false)
  const [noTable,   setNoTable]   = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await authClient
      .from('alerts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if ((error as { code?: string } | null)?.code === '42P01') { setNoTable(true); setLoading(false); return }
    setAlerts((data as Alert[] | null) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function acknowledge(id: string) {
    await authClient.from('alerts').update({ status: 'acknowledged', acknowledged_at: new Date().toISOString() }).eq('id', id)
    setAlerts(as => as.map(a => a.id === id ? { ...a, status: 'acknowledged', acknowledged_at: new Date().toISOString() } : a))
  }

  const active = alerts.filter(a => a.status === 'active')
  const shown  = showAll ? alerts : alerts.filter(a => a.status === 'active')

  if (noTable) return (
    <div style={{ padding: '30px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${BORDER}`, color: 'rgba(255,255,255,0.55)', fontSize: 13 }}>
      🚨 ยังไม่มีตาราง alerts — กรุณา run SQL migration ก่อน
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.85)' }}>การแจ้งเตือน</span>
          {active.length > 0 && (
            <span style={{ marginLeft: 8, padding: '1px 8px', borderRadius: 99, backgroundColor: `${RED}22`, color: RED, fontSize: 11, fontWeight: 700 }}>{active.length} ใหม่</span>
          )}
        </div>
        <button onClick={() => setShowAll(v => !v)}
          style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', background: 'none', border: 'none', cursor: 'pointer' }}>
          {showAll ? 'ซ่อนที่รับทราบแล้ว' : 'ดูทั้งหมด'}
        </button>
      </div>

      {loading ? (
        [1,2].map(k => <div key={k} style={{ height: 80, borderRadius: 12, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : shown.length === 0 ? (
        <div style={{ padding: '30px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 12, border: `1px solid ${BORDER}` }}>
          <div style={{ fontSize: 28, marginBottom: 8 }}>✅</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>ไม่มีการแจ้งเตือนที่รอดำเนินการ</div>
        </div>
      ) : (
        shown.map(alert => {
          const sc  = SEV_COLOR[alert.severity] ?? ORANGE
          const acked = alert.status === 'acknowledged'
          return (
            <div key={alert.id} style={{ padding: '14px 18px', borderRadius: 12, backgroundColor: CARD, border: `1px solid ${acked ? BORDER : sc + '44'}`, opacity: acked ? 0.55 : 1, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <div style={{ flexShrink: 0, marginTop: 2 }}>
                <span style={{ padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700, color: sc, backgroundColor: sc + '18', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {SEV_LABEL[alert.severity] ?? alert.severity}
                </span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: acked ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.85)', lineHeight: 1.6, marginBottom: 4 }}>{alert.message}</div>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>
                  {new Date(alert.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Vientiane', dateStyle: 'short', timeStyle: 'short' })}
                  {acked && <span style={{ marginLeft: 8 }}>· รับทราบแล้ว</span>}
                </div>
              </div>
              {!acked && (
                <button onClick={() => void acknowledge(alert.id)}
                  style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 7, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: 'rgba(255,255,255,0.55)', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  รับทราบ ✓
                </button>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}

// ─── QuestsSection ────────────────────────────────────────────────────────────

const QUEST_CATEGORY_ICON: Record<string, string> = {
  inventory: '📦', marketing: '📣', upsell: '💵', customer: '👥', staff: '👤', cost: '💰',
}
const QUEST_CATEGORY_LABEL: Record<string, string> = {
  inventory: 'สต็อก', marketing: 'การตลาด', upsell: 'อัพเซลล์', customer: 'ลูกค้า', staff: 'พนักงาน', cost: 'ต้นทุน',
}
const QUEST_DIFF_COLOR: Record<string, string> = { easy: '#4cba7f', medium: '#ff9933', hard: '#ff4d4d' }
const QUEST_DIFF_LABEL: Record<string, string> = { easy: '🟢 ง่าย', medium: '🟡 ปานกลาง', hard: '🔴 ยาก' }

function QuestsSection() {
  const [quests,     setQuests]     = useState<AlanQuest[]>([])
  const [loading,    setLoading]    = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genMsg,     setGenMsg]     = useState('')
  const [expanded,   setExpanded]   = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<'all' | 'daily' | 'weekly'>('all')
  const [catFilter,  setCatFilter]  = useState<string>('all')
  const [completing, setCompleting] = useState<string | null>(null)
  const [actualInput, setActualInput] = useState('')
  const [celebrate,  setCelebrate]  = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await authClient
      .from('alan_quests')
      .select('*')
      .in('status', ['active', 'accepted', 'in_progress', 'completed'])
      .order('created_at', { ascending: false })
    setQuests((data as AlanQuest[] | null) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function generate() {
    setGenerating(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-quests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      if (data.ok) { setGenMsg(`✓ สร้าง ${data.count} เควส`); await load() }
      else setGenMsg(`ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenerating(false)
  }

  async function acceptQuest(id: string) {
    await authClient.from('alan_quests').update({ status: 'in_progress', accepted_at: new Date().toISOString() }).eq('id', id)
    setQuests(qs => qs.map(q => q.id === id ? { ...q, status: 'in_progress', accepted_at: new Date().toISOString() } : q))
  }

  async function completeQuest(id: string, actualLak: number) {
    await authClient.from('alan_quests').update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      actual_outcome_lak: actualLak,
    }).eq('id', id)
    setQuests(qs => qs.map(q => q.id === id ? { ...q, status: 'completed', actual_outcome_lak: actualLak } : q))
    setCelebrate(id)
    setCompleting(null)
    setActualInput('')
    setTimeout(() => setCelebrate(null), 3000)
  }

  async function rejectQuest(id: string) {
    await authClient.from('alan_quests').update({ status: 'rejected' }).eq('id', id)
    setQuests(qs => qs.filter(q => q.id !== id))
  }

  const CATS = ['all', 'inventory', 'marketing', 'upsell', 'customer', 'staff', 'cost']

  const visible = quests.filter(q => {
    if (typeFilter !== 'all' && q.type !== typeFilter) return false
    if (catFilter  !== 'all' && q.category !== catFilter) return false
    return true
  })

  const doneCount = quests.filter(q => q.status === 'completed').length
  const totalReward = quests.filter(q => q.status === 'completed' && q.actual_outcome_lak)
    .reduce((sum, q) => sum + (q.actual_outcome_lak ?? 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.85)' }}>เควสวันนี้ — Alan AI</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>ภารกิจที่ทำได้จริง วัดผลได้ อิงข้อมูลร้านจริง</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? GREEN : RED }}>{genMsg}</span>}
          <button onClick={() => void generate()} disabled={generating}
            style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}12`, color: GOLD, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: generating ? 0.5 : 1 }}>
            {generating ? 'กำลังสร้าง...' : '🔄 สร้างเควส'}
          </button>
        </div>
      </div>

      {/* Stats row */}
      {doneCount > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ padding: '10px 16px', borderRadius: 10, backgroundColor: `${GREEN}18`, border: `1px solid ${GREEN}33`, fontSize: 12, color: GREEN }}>
            ✓ เสร็จแล้ว {doneCount} เควส
          </div>
          {totalReward > 0 && (
            <div style={{ padding: '10px 16px', borderRadius: 10, backgroundColor: `${GOLD}18`, border: `1px solid ${GOLD}33`, fontSize: 12, color: GOLD }}>
              💰 กำไรจริง {totalReward.toLocaleString()} ₭
            </div>
          )}
        </div>
      )}

      {/* Type filter */}
      <div style={{ display: 'flex', gap: 6 }}>
        {(['all', 'daily', 'weekly'] as const).map(t => (
          <button key={t} onClick={() => setTypeFilter(t)}
            style={{ padding: '6px 14px', borderRadius: 8, border: `1px solid ${typeFilter === t ? GOLD : BORDER}`, backgroundColor: typeFilter === t ? `${GOLD}18` : 'transparent', color: typeFilter === t ? GOLD : 'rgba(255,255,255,0.55)', fontSize: 12, cursor: 'pointer' }}>
            {t === 'all' ? 'ทั้งหมด' : t === 'daily' ? 'วันนี้' : 'สัปดาห์นี้'}
          </button>
        ))}
      </div>

      {/* Category filter */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {CATS.map(c => (
          <button key={c} onClick={() => setCatFilter(c)}
            style={{ padding: '5px 12px', borderRadius: 7, border: `1px solid ${catFilter === c ? GOLD : BORDER}`, backgroundColor: catFilter === c ? `${GOLD}18` : 'transparent', color: catFilter === c ? GOLD : 'rgba(255,255,255,0.55)', fontSize: 11, cursor: 'pointer' }}>
            {c === 'all' ? 'ทั้งหมด' : `${QUEST_CATEGORY_ICON[c]} ${QUEST_CATEGORY_LABEL[c]}`}
          </button>
        ))}
      </div>

      {/* Quest cards */}
      {loading ? (
        [1,2,3].map(k => <div key={k} style={{ height: 170, borderRadius: 14, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : visible.length === 0 ? (
        <div style={{ padding: '50px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${BORDER}` }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>🎯</div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', marginBottom: 6 }}>ยังไม่มีเควส</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>กด &quot;สร้างเควส&quot; เพื่อให้ Alan วิเคราะห์และสร้างภารกิจวันนี้</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {visible.map(q => {
            const isExp      = expanded === q.id
            const steps      = Array.isArray(q.action_steps) ? q.action_steps as string[] : []
            const isDone     = q.status === 'completed'
            const isActive   = q.status === 'in_progress' || q.status === 'accepted'
            const diffColor  = QUEST_DIFF_COLOR[q.difficulty] ?? GOLD
            const isCelebrating = celebrate === q.id
            const isCompleting  = completing === q.id

            return (
              <div key={q.id} style={{
                padding: 20, borderRadius: 14, backgroundColor: CARD,
                border: `1px solid ${isDone ? `${GREEN}44` : isActive ? `${GOLD}44` : BORDER}`,
                opacity: isDone ? 0.8 : 1,
                transition: 'all 0.3s ease',
                position: 'relative',
                overflow: 'hidden',
              }}>
                {/* Celebration overlay */}
                {isCelebrating && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: `${GREEN}22`, borderRadius: 14, zIndex: 10, fontSize: 40, animation: 'pulse 0.5s ease' }}>
                    🎉
                  </div>
                )}

                {/* Header row */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 18 }}>{QUEST_CATEGORY_ICON[q.category] ?? '🎯'}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: diffColor, backgroundColor: `${diffColor}18`, padding: '2px 10px', borderRadius: 99, letterSpacing: '0.5px' }}>
                      {QUEST_DIFF_LABEL[q.difficulty] ?? q.difficulty}
                    </span>
                    <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', backgroundColor: '#1a1a1a', padding: '2px 8px', borderRadius: 6 }}>
                      {q.type === 'weekly' ? '📅 สัปดาห์' : '⚡ วันนี้'}
                    </span>
                    {isDone && <span style={{ fontSize: 11, color: GREEN, fontWeight: 700 }}>✓ เสร็จแล้ว</span>}
                    {isActive && !isDone && <span style={{ fontSize: 11, color: GOLD, fontWeight: 700 }}>⚡ กำลังทำ</span>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                    {q.estimated_reward_lak > 0 && (
                      <span style={{ fontSize: 12, color: GREEN, fontWeight: 700 }}>+{q.estimated_reward_lak.toLocaleString()} ₭</span>
                    )}
                    {q.required_investment_lak > 0 && (
                      <span style={{ fontSize: 11, color: ORANGE }}>ลงทุน {q.required_investment_lak.toLocaleString()} ₭</span>
                    )}
                  </div>
                </div>

                {/* Title + description */}
                <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', marginBottom: 5 }}>{q.title}</div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', lineHeight: 1.6, marginBottom: 10 }}>{q.description}</div>

                {/* Estimated outcome */}
                {q.estimated_outcome && (
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 12, fontStyle: 'italic' }}>
                    📈 {q.estimated_outcome}
                  </div>
                )}

                {/* Steps — collapsible */}
                {steps.length > 0 && isExp && (
                  <div style={{ marginBottom: 14, padding: '12px 16px', backgroundColor: '#1a1a1a', borderRadius: 10, border: `1px solid ${BORDER}` }}>
                    <div style={{ fontSize: 10, color: GOLD, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '1px' }}>ขั้นตอนปฏิบัติ</div>
                    {steps.map((step, si) => (
                      <div key={si} style={{ display: 'flex', gap: 8, marginBottom: 6, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>
                        <span style={{ color: GOLD, flexShrink: 0, minWidth: 22, fontWeight: 700 }}>{si + 1}.</span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Complete form */}
                {isCompleting && (
                  <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input aria-label="กำไรจริง (LAK)"
                      type="number"
                      placeholder="กำไรจริง (LAK)"
                      value={actualInput}
                      onChange={e => setActualInput(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: '#1a1a1a', color: '#fff', fontSize: 13, width: 180 }}
                    />
                    <button onClick={() => void completeQuest(q.id, Number(actualInput) || 0)}
                      style={{ padding: '8px 16px', borderRadius: 8, border: 'none', backgroundColor: GREEN, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ยืนยัน ✓
                    </button>
                    <button onClick={() => { setCompleting(null); setActualInput('') }}
                      style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: 'rgba(255,255,255,0.55)', fontSize: 12, cursor: 'pointer' }}>
                      ยกเลิก
                    </button>
                  </div>
                )}

                {/* Action buttons */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!isDone && !isActive && (
                    <button onClick={() => void acceptQuest(q.id)}
                      style={{ padding: '7px 18px', borderRadius: 8, border: 'none', backgroundColor: GOLD, color: '#000', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ลงมือทำ →
                    </button>
                  )}
                  {isActive && !isDone && !isCompleting && (
                    <button onClick={() => setCompleting(q.id)}
                      style={{ padding: '7px 16px', borderRadius: 8, border: 'none', backgroundColor: GREEN, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ทำเสร็จแล้ว ✓
                    </button>
                  )}
                  {steps.length > 0 && (
                    <button onClick={() => setExpanded(isExp ? null : q.id)}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: 'rgba(255,255,255,0.55)', fontSize: 12, cursor: 'pointer' }}>
                      {isExp ? 'ซ่อน ▲' : 'ดูขั้นตอน ▾'}
                    </button>
                  )}
                  {!isDone && (
                    <button onClick={() => void rejectQuest(q.id)}
                      style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${RED}33`, backgroundColor: 'transparent', color: RED, fontSize: 12, cursor: 'pointer', opacity: 0.55 }}>
                      ข้าม
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── InsightsSection ──────────────────────────────────────────────────────────

function InsightsSection() {
  const [insights,   setInsights]   = useState<AlanInsight[]>([])
  const [loading,    setLoading]    = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genMsg,     setGenMsg]     = useState('')
  const [expanded,   setExpanded]   = useState<string | null>(null)

  const todayVN = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await authClient.from('alan_insights')
      .select('*').eq('date', todayVN).order('created_at', { ascending: true })
    setInsights((data as AlanInsight[] | null) ?? [])
    setLoading(false)
  }, [todayVN])

  useEffect(() => { void load() }, [load])

  async function generate() {
    setGenerating(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-insights`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      if (data.ok) { setGenMsg(`✓ สร้าง ${data.count} insights`); await load() }
      else setGenMsg(`ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenerating(false)
  }

  async function updateStatus(id: string, status: string) {
    await authClient.from('alan_insights').update({ status }).eq('id', id)
    setInsights(ins => ins.map(i => i.id === id ? { ...i, status } : i))
  }

  const PCOLOR = { high: RED, medium: ORANGE, low: GREEN }
  const PLABEL = { high: 'สำคัญมาก', medium: 'ปานกลาง', low: 'ทั่วไป' }
  const TICON: Record<string, string> = { sales: '💰', stock: '📦', cash: '💵', margin: '📊', marketing: '📣', staff: '👥', general: '🔍' }

  const active   = insights.filter(i => i.status !== 'rejected')
  const rejCount = insights.filter(i => i.status === 'rejected').length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.85)' }}>Insights วันนี้ — {todayVN}</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>วิเคราะห์โดย Alan AI — constraint-aware (เงินสด / งบ / สต็อก)</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? GREEN : RED }}>{genMsg}</span>}
          <button onClick={() => void generate()} disabled={generating}
            style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}12`, color: GOLD, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: generating ? 0.5 : 1 }}>
            {generating ? 'กำลังวิเคราะห์...' : '🔄 สร้างใหม่'}
          </button>
        </div>
      </div>

      {loading ? (
        [1,2].map(k => <div key={k} style={{ height: 160, borderRadius: 14, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : active.length === 0 ? (
        <div style={{ padding: '50px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${BORDER}` }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🤖</div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', marginBottom: 6 }}>ยังไม่มี Insights วันนี้</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>กด &quot;สร้างใหม่&quot; เพื่อให้ Alan วิเคราะห์ข้อมูลล่าสุด</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {active.map(ins => {
            const pc   = PCOLOR[ins.priority] ?? GOLD
            const isExp = expanded === ins.id
            const done  = ins.status === 'accepted' || ins.status === 'completed'
            const steps = Array.isArray(ins.action_steps) ? ins.action_steps as string[] : []
            return (
              <div key={ins.id} style={{ padding: 20, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${pc}33`, opacity: done ? 0.72 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 18 }}>{TICON[ins.type] ?? '🔍'}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: pc, backgroundColor: `${pc}18`, padding: '2px 10px', borderRadius: 99, textTransform: 'uppercase', letterSpacing: '1px' }}>
                      {PLABEL[ins.priority] ?? ins.priority}
                    </span>
                    {done && <span style={{ fontSize: 11, color: GREEN, fontWeight: 600 }}>✓ รับแล้ว</span>}
                  </div>
                  {ins.required_investment > 0 && (
                    <span style={{ fontSize: 11, color: ORANGE }}>💰 {ins.required_investment.toLocaleString()} ₭</span>
                  )}
                </div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.75, marginBottom: 7 }}>
                  <span style={{ color: GOLD, fontWeight: 600 }}>🔍 พบ: </span>{ins.observation}
                </div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)', lineHeight: 1.75, marginBottom: 10 }}>
                  <span style={{ color: GREEN, fontWeight: 600 }}>💡 แนะนำ: </span>{ins.recommendation}
                </div>
                {ins.expected_outcome && (
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 12, fontStyle: 'italic' }}>
                    📈 {ins.expected_outcome}
                  </div>
                )}
                {isExp && steps.length > 0 && (
                  <div style={{ marginBottom: 14, padding: '12px 16px', backgroundColor: '#1a1a1a', borderRadius: 10, border: `1px solid ${BORDER}` }}>
                    <div style={{ fontSize: 10, color: GOLD, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '1px' }}>ขั้นตอนปฏิบัติ</div>
                    {steps.map((step, si) => (
                      <div key={si} style={{ display: 'flex', gap: 8, marginBottom: 5, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>
                        <span style={{ color: GOLD, flexShrink: 0, minWidth: 20 }}>{si + 1}.</span><span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!done && (
                    <button onClick={() => void updateStatus(ins.id, 'accepted')}
                      style={{ padding: '7px 16px', borderRadius: 8, border: 'none', backgroundColor: GREEN, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ลงมือทำ ✓
                    </button>
                  )}
                  {ins.status === 'accepted' && (
                    <button onClick={() => void updateStatus(ins.id, 'completed')}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${GREEN}55`, backgroundColor: 'transparent', color: GREEN, fontSize: 12, cursor: 'pointer' }}>
                      ทำเสร็จแล้ว
                    </button>
                  )}
                  {steps.length > 0 && (
                    <button onClick={() => setExpanded(isExp ? null : ins.id)}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: 'rgba(255,255,255,0.55)', fontSize: 12, cursor: 'pointer' }}>
                      {isExp ? 'ซ่อน ▲' : 'ดูรายละเอียด ▾'}
                    </button>
                  )}
                  {!done && (
                    <button onClick={() => void updateStatus(ins.id, 'rejected')}
                      style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${RED}33`, backgroundColor: 'transparent', color: RED, fontSize: 12, cursor: 'pointer', opacity: 0.6 }}>
                      ไม่สนใจ
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {rejCount > 0 && (
        <div style={{ textAlign: 'center', fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>
          {rejCount} insight ถูกซ่อน (ไม่สนใจ)
        </div>
      )}
    </div>
  )
}

// ─── ActionLogSection ─────────────────────────────────────────────────────────

function ActionLogSection() {
  const [logs,    setLogs]    = useState<AlanInsight[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    authClient.from('alan_insights')
      .select('*')
      .in('status', ['accepted', 'completed', 'rejected'])
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => { setLogs((data as AlanInsight[] | null) ?? []); setLoading(false) })
  }, [])

  const STATUS_C: Record<string, string> = { accepted: ORANGE, completed: GREEN, rejected: 'rgba(255,255,255,0.55)' }
  const STATUS_L: Record<string, string> = { accepted: 'รับแล้ว', completed: 'เสร็จแล้ว', rejected: 'ไม่สนใจ', new: 'ใหม่', viewed: 'เปิดดู' }
  const TICON: Record<string, string>    = { sales: '💰', stock: '📦', cash: '💵', margin: '📊', marketing: '📣', staff: '👥', general: '🔍' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>ประวัติ Insights ที่ดำเนินการแล้ว (60 รายการล่าสุด)</div>
      <div style={{ padding: 22, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${BORDER}` }}>
        {loading ? (
          <div style={{ height: 80, borderRadius: 10, backgroundColor: '#0f0f0f', animation: 'pulse 1.5s infinite' }} />
        ) : logs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'rgba(255,255,255,0.55)' }}>ยังไม่มีประวัติการดำเนินการ</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 500 }}>
              <thead>
                <tr style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px' }}>
                  {['วันที่', '', 'คำแนะนำ', 'ลงทุน (₭)', 'สถานะ'].map((h, i) => (
                    <th key={i} style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 500, borderBottom: `1px solid ${BORDER}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map(ins => (
                  <tr key={ins.id} style={{ borderBottom: `1px solid ${BORDER}22` }}>
                    <td style={{ padding: '8px 10px', color: 'rgba(255,255,255,0.55)', fontSize: 11, whiteSpace: 'nowrap' }}>{ins.date}</td>
                    <td style={{ padding: '8px 10px', fontSize: 16 }}>{TICON[ins.type] ?? '🔍'}</td>
                    <td style={{ padding: '8px 10px', color: 'rgba(255,255,255,0.65)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ins.recommendation}</td>
                    <td style={{ padding: '8px 10px', color: ORANGE, fontVariantNumeric: 'tabular-nums' }}>{ins.required_investment > 0 ? ins.required_investment.toLocaleString() : '—'}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: STATUS_C[ins.status] ?? 'rgba(255,255,255,0.55)' }}>
                        {STATUS_L[ins.status] ?? ins.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── AISettingsSection ────────────────────────────────────────────────────────

function AISettingsSection() {
  const [enabled,       setEnabled]       = useState<boolean | null>(null)
  const [saving,        setSaving]        = useState(false)
  const [genInsight,    setGenInsight]    = useState(false)
  const [genQuest,      setGenQuest]      = useState(false)
  const [genMsg,        setGenMsg]        = useState('')
  const [toggleError,   setToggleError]   = useState('')

  // The anon table policy doesn't expose this key, so read it through get_site_settings
  useEffect(() => {
    supabase.rpc('get_site_settings').then(({ data, error }) => {
      if (error || !data) { setToggleError(`โหลดค่าไม่สำเร็จ${error ? ` (${dbErrorText(error)})` : ''}`); return }
      setEnabled((data as Record<string, string | null>).alan_insights_enabled === 'true')
    }, () => setToggleError('โหลดค่าไม่สำเร็จ — เชื่อมต่อไม่ได้'))
  }, [])

  async function toggleEnabled(v: boolean) {
    if (saving) return
    setSaving(true); setToggleError('')
    try {
      const { error } = await authClient.rpc('update_site_setting', { p_key: 'alan_insights_enabled', p_value: v ? 'true' : 'false' })
      if (error) setToggleError(`บันทึกไม่สำเร็จ (${dbErrorText(error)})`)
      else setEnabled(v)
    } catch {
      setToggleError('บันทึกไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setSaving(false)
    }
  }

  async function generateInsights() {
    setGenInsight(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-insights`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      setGenMsg(data.ok ? `✓ สร้าง ${data.count} insights เรียบร้อย` : `ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenInsight(false)
  }

  async function generateQuests() {
    setGenQuest(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-quests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      setGenMsg(data.ok ? `✓ สร้าง ${data.count} เควส เรียบร้อย` : `ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenQuest(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
      <div style={{ padding: 22, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${BORDER}` }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 18, color: 'rgba(255,255,255,0.85)' }}>ตั้งค่า Alan AI</div>
        {enabled !== null && (
          <SettingsToggle
            value={enabled}
            onChange={v => void toggleEnabled(v)}
            label={saving ? 'กำลังบันทึก...' : 'สร้าง Insights อัตโนมัติ'}
            sub="ทุกวัน 02:00 (เวลาลาว) — ต้องการ pg_cron + alan-insights deployed"
          />
        )}
        {toggleError && <div style={{ marginTop: 8, fontSize: 12, color: RED }}>{toggleError}</div>}
        <div style={{ marginTop: 20, padding: '12px 16px', backgroundColor: '#1a1a1a', borderRadius: 10, fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.8 }}>
          Alan AI วิเคราะห์โดยคำนึงถึง:<br />
          • เงินสดในมือ (real-time)<br />
          • งบประมาณคงเหลือในแต่ละหมวด<br />
          • สต็อกวิกฤต / ใกล้หมด<br />
          • กำไรต่ำกว่าเกณฑ์<br />
          • เมนูขายน้อย / ขายดี 7-30 วัน
        </div>
        <div style={{ marginTop: 18, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button onClick={() => void generateInsights()} disabled={genInsight || genQuest}
            style={{ padding: '10px 18px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}12`, color: GOLD, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: genInsight ? 0.6 : 1 }}>
            {genInsight ? 'กำลังวิเคราะห์...' : '🔄 สร้าง Insights ตอนนี้'}
          </button>
          <button onClick={() => void generateQuests()} disabled={genInsight || genQuest}
            style={{ padding: '10px 18px', borderRadius: 8, border: 'none', backgroundColor: GOLD, color: '#000', fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: genQuest ? 0.6 : 1 }}>
            {genQuest ? 'กำลังสร้าง...' : '🎯 สร้าง Quests ตอนนี้'}
          </button>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? GREEN : RED }}>{genMsg}</span>}
        </div>
      </div>
    </div>
  )
}

// ─── ChatSection ──────────────────────────────────────────────────────────────

function ChatSection() {
  type Msg = { role: 'user' | 'assistant'; content: string; ts: number }
  const [messages,   setMessages]   = useState<Msg[]>([])
  const [input,      setInput]      = useState('')
  const [loading,    setLoading]    = useState(false)
  const [context,    setContext]    = useState('')
  const [ctxLoading, setCtxLoading] = useState(true)
  const [copied,     setCopied]     = useState<number | null>(null)
  const bottomRef    = useRef<HTMLDivElement>(null)
  const briefingSent = useRef(false)

  const PRESETS = [
    '🔥 วิเคราะห์ภาพรวมวันนี้',
    '📉 อะไรที่ต้องแก้ไขด่วน?',
    '💰 จะเพิ่มรายได้ยังไง?',
    '🛒 สั่งซื้อวัตถุดิบอะไรดี?',
    '👥 ทีมงานเป็นยังไงบ้าง?',
    '📅 วางแผนสัปดาห์หน้า',
  ]

  useEffect(() => {
    async function loadCtx() {
      const now     = new Date()
      const today   = now.toLocaleDateString('en-CA',  { timeZone: 'Asia/Vientiane' })
      const timeStr = now.toLocaleTimeString('th-TH',  { timeZone: 'Asia/Vientiane', hour: '2-digit', minute: '2-digit' })
      const dayName = now.toLocaleDateString('th-TH',  { timeZone: 'Asia/Vientiane', weekday: 'long' })
      const dow     = now.toLocaleDateString('en-US',  { timeZone: 'Asia/Vientiane', weekday: 'short' })
      const isWeekend = dow === 'Sat' || dow === 'Sun'

      // a failed read must reach the AI as "no data": a 0 would be read as a fact
      const readSales = (from: string, to: string) => fetchSalesSummary(from, to)
        .then(data => ({ data, error: null }), (e: unknown) => ({ data: null, error: e instanceof Error ? e.message : String(e) }))
      const [tRes, yRes, s30Res, sdRes, stRes, saRes, qRes, cashRes, budgetRes] = await Promise.all([
        readSales(laoDate(), laoDate()),
        readSales(laoDate(1), laoDate(1)),
        readSales(laoDate(29), laoDate()),
        authClient.rpc('get_stock_detail'),
        authClient.rpc('get_staff_today_status'),
        authClient.rpc('get_staff_analytics'),
        authClient.rpc('get_queue_performance', { p_days: 1 }),
        authClient.rpc('get_current_cash_balance'),
        authClient.rpc('get_budget_summary'),
      ])

      const stock      = (sdRes.data as StockDetail[] ) ?? []
      const staffToday = (stRes.data as StaffToday[]  ) ?? []
      const staffAna   = (saRes.data as StaffAnalytics[]) ?? []
      const queue      = qRes.data  as QueuePerf      | null
      const cashBalance = cashRes.error ? null : Number(cashRes.data)
      type BudgetRow2 = { category: string; monthly_budget_lak: number; spent_this_month: number }
      const budgets2   = (budgetRes.data as BudgetRow2[]) ?? []
      const mktBudget2 = budgets2.find(b => b.category === 'การตลาด')
      const mktRemaining2 = mktBudget2 ? Math.max(0, mktBudget2.monthly_budget_lak - mktBudget2.spent_this_month) : null

      const noData = (what: string, why: string) => `ไม่มีข้อมูล: โหลด${what}ไม่ได้ (${why}) ห้ามถือว่าเป็น 0`
      const profitText = (s: SalesSummary) => {
        const pct = marginPct(s)
        if (s.profit === null) return s.bills === 0 ? 'ยังไม่มีการขาย' : 'ไม่มีข้อมูลต้นทุน'
        return `${s.profit.toLocaleString()} LAK${pct === null ? '' : ` (${pct.toFixed(1)}%)`}`
          + (s.items_without_cost > 0 ? ` ไม่รวม ${s.items_without_cost} รายการที่ไม่มีข้อมูลต้นทุน` : '')
      }
      const menuLine = (m: SalesSummary['menus'][number], i: number) =>
        `${i + 1}. ${m.product_name}: ${m.qty}แก้ว | ${m.net.toLocaleString()}LAK | Margin ${marginPct(m) === null ? 'ไม่มีข้อมูล' : `${marginPct(m)?.toFixed(1)}%`}`
      const menuLines = (pick: (menus: SalesSummary['menus']) => SalesSummary['menus']) =>
        s30Res.data ? pick(s30Res.data.menus).map(menuLine) : [noData('ยอดขายเมนู', s30Res.error)]

      const lowStock   = stock.filter(s => s.reorder_point != null && s.current_qty <= s.reorder_point)
      const presentStaff = staffToday.filter(s => s.clock_in)
      const lateStaff    = staffToday.filter(s => s.late_minutes && s.late_minutes > 0)
      const topPerformer = [...staffAna].sort((a, b) => b.total_orders - a.total_orders)[0]

      const lines = [
        `=== ALAN CAFE — BUSINESS INTELLIGENCE REPORT ===`,
        `วันที่: ${today} (${dayName})${isWeekend ? ' [วันหยุดสุดสัปดาห์]' : ' [วันธรรมดา]'}`,
        `เวลา: ${timeStr} ICT (เวลาลาว, ร้านอยู่แขวงอัตตะปือ)`,
        ``,
        `=== ⚠️ FINANCIAL CONSTRAINTS (HARD LIMITS) ===`,
        cashRes.error || cashBalance === null
          ? noData('เงินสดในมือ', cashRes.error ? dbErrorText(cashRes.error) : 'ไม่มีค่า')
          : `เงินสดในมือ: ${cashBalance.toLocaleString()} LAK${cashBalance < 1000000 ? ' ⚠️ ต่ำมาก — แนะนำเฉพาะวิธีฟรีหรือต้นทุนต่ำ' : ''}`,
        budgetRes.error
          ? noData('งบประมาณ', dbErrorText(budgetRes.error))
          : mktRemaining2 != null ? `งบการตลาดคงเหลือ: ${mktRemaining2.toLocaleString()} LAK` : '',
        `ห้ามแนะนำใช้เงินเกินเงินสดในมือ`,
        ``,
        `=== ยอดขายวันนี้ ===`,
        ...(tRes.data
          ? [
              `ยอดขายหลังหักส่วนลด: ${tRes.data.net.toLocaleString()} LAK (ส่วนลด ${tRes.data.discount.toLocaleString()} LAK)`,
              `Orders: ${tRes.data.bills} บิล | Items: ${tRes.data.items}`,
              `กำไรขั้นต้น: ${profitText(tRes.data)}`,
            ]
          : [noData('ยอดขายวันนี้', tRes.error)]),
        yRes.data
          ? `เมื่อวาน: ${yRes.data.net.toLocaleString()} LAK${tRes.data && yRes.data.net > 0 ? ` (เปลี่ยนแปลง: ${((tRes.data.net - yRes.data.net) / yRes.data.net * 100).toFixed(1)}%)` : ''}`
          : noData('ยอดขายเมื่อวาน', yRes.error),
        ``,
        `=== เมนูขายดีสุด 30 วัน — Top 10 ===`,
        ...menuLines(menus => menus.slice(0, 10)),
        ``,
        `=== เมนูขายน้อย — Bottom 5 (ผู้สมัครถูกตัดออก) ===`,
        ...menuLines(menus => menus.filter(m => m.recipe_id !== null).reverse().slice(0, 5)),
        ``,
        `=== สต็อกวิกฤต (ต่ำกว่า Reorder Point) ===`,
        sdRes.error
          ? noData('สต็อก', dbErrorText(sdRes.error))
          : lowStock.length > 0
          ? lowStock.map(s =>
              `- ${s.name}: ${s.current_qty}${s.unit} / reorder:${s.reorder_point} | หมดใน ~${s.days_until_empty ?? '?'} วัน | ซัพพลายเออร์: ${s.supplier ?? 'ไม่มี'}`
            ).join('\n')
          : 'สต็อกทุกรายการอยู่ในระดับปกติ',
        ``,
        `=== พนักงานวันนี้ ===`,
        // without the data, "0 / 0 present, nobody late" would be read by the AI as fact
        ...(stRes.error
          ? [noData('การลงเวลาวันนี้', dbErrorText(stRes.error))]
          : [
              `เข้างาน: ${presentStaff.length} / ${staffToday.length} คน`,
              lateStaff.length > 0
                ? `มาสาย: ${lateStaff.map(s => `${s.name_th ?? s.name} (${s.late_minutes}นาที)`).join(', ')}`
                : 'ไม่มีพนักงานมาสาย',
            ]),
        saRes.error
          ? noData('สถิติพนักงาน 30 วัน', dbErrorText(saRes.error))
          : topPerformer
            ? `Top performer 30วัน: ${topPerformer.name} — ${topPerformer.total_orders} orders, ${topPerformer.punctuality_pct?.toFixed(0)}% punctuality`
            : '',
        ``,
        `=== คิว ===`,
        qRes.error
          ? noData('คิว', dbErrorText(qRes.error))
          : queue
          ? `Peak hour: ${queue.peak_hour}:00 | Orders/ชั่วโมง: ${queue.orders_per_hour?.toFixed(1)}`
          : 'ไม่มีข้อมูลคิววันนี้',
        ``,
        `=== Finance 30 วัน ===`,
        ...(s30Res.data
          ? [
              `ยอดขายรวม 30 วัน (หลังหักส่วนลด): ${s30Res.data.net.toLocaleString()} LAK`,
              `ยอดขายเฉลี่ย/วัน: ${Math.round(s30Res.data.net / 30).toLocaleString()} LAK`,
              `กำไรขั้นต้น 30 วัน: ${profitText(s30Res.data)}`,
            ]
          : [noData('ยอดขาย 30 วัน', s30Res.error)]),
      ]

      setContext(lines.filter(l => l !== undefined).join('\n'))
      setCtxLoading(false)
    }
    void loadCtx()
  }, [])

  // Proactive morning briefing — fires once after context loads. ask is reached through a ref:
  // it is a new function every render, and re-running on it would send the briefing again
  // after "clear chat" (which resets briefingSent).
  const askRef = useRef(ask)
  useEffect(() => { askRef.current = ask })
  useEffect(() => {
    if (!ctxLoading && !briefingSent.current) {
      briefingSent.current = true
      void askRef.current('สวัสดีครับ! ช่วยสรุปสถานการณ์ Alan Cafe วันนี้แบบครบถ้วน — ยอดขาย สต็อกวิกฤต และ 3 สิ่งที่ต้องทำด่วนวันนี้')
    }
  }, [ctxLoading])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function ask(question: string) {
    if (!question.trim() || loading) return
    const history = messages.map(m => ({ role: m.role, content: m.content }))
    setMessages(m => [...m, { role: 'user', content: question, ts: Date.now() }])
    setInput('')
    setLoading(true)

    const systemInstruction = `You are "Alan" — a world-class F&B business consultant with 20 years of hands-on experience in Southeast Asian café markets. You are the embedded AI intelligence inside Alan Cafe's proprietary Cafe OS in Attapeu, Laos.

About Alan Cafe:
- Specialty coffee shop in Attapeu, Laos serving coffee, drinks, and food
- Runs a custom Cafe OS with POS, inventory, staff, CRM, and finance modules
- Customers are a mix of local Lao people and expats

Your communication style:
- Always structure responses as: 📊 สรุปข้อมูล → 💡 ข้อค้นพบสำคัญ → ✅ แผนปฏิบัติ (numbered, prioritized by urgency)
- Speak Thai by default. Switch to Lao if user writes Lao. Switch to English if user writes English.
- ALWAYS reference specific menu item names, real staff names, and actual numbers — never give generic advice
- Benchmark against F&B industry standards: food cost 20-28%, beverage margin 65-75%, labor 25-30%, net profit 10-15%
- Think proactively: identify declining trends BEFORE they become problems
- For low stock: state urgency level (🔴 Critical / 🟡 Warning) and days until stockout
- Keep responses concise but complete. Use **bold** for key numbers and bullet points for lists.

Current real-time business data:
${context}`

    try {
      const contents = [
        ...history
          .filter(m => m.role === 'user' || m.role === 'assistant')
          .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        { role: 'user', parts: [{ text: question }] },
      ]
      const res = await fetch(AI_ANALYST_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ messages: contents, context: systemInstruction }),
      })
      const json = await res.json()
      const answer = json?.text ?? JSON.stringify(json?.error ?? json)
      setMessages(m => [...m, { role: 'assistant', content: answer, ts: Date.now() }])
    } catch {
      setMessages(m => [...m, { role: 'assistant', content: 'ไม่สามารถเชื่อมต่อ Alan AI ได้ กรุณาลองใหม่', ts: Date.now() }])
    }
    setLoading(false)
  }

  function copyMsg(content: string, idx: number) {
    navigator.clipboard.writeText(content).catch(() => null)
    setCopied(idx)
    setTimeout(() => setCopied(null), 1500)
  }

  function fmtTime(ts: number) {
    return new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 180px)', gap: 14 }}>

      {/* Status + clear bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 14px', borderRadius: 9, backgroundColor: CARD, border: `1px solid ${BORDER}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: ctxLoading ? ORANGE : GREEN, flexShrink: 0, boxShadow: `0 0 5px ${ctxLoading ? ORANGE : GREEN}` }} />
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>
            {ctxLoading ? 'กำลังโหลดข้อมูลธุรกิจ...' : 'Alan AI พร้อม — ข้อมูล real-time 7 แหล่งโหลดแล้ว'}
          </span>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => { setMessages([]); briefingSent.current = false }}
            style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 8px' }}
          >
            ล้างประวัติ ✕
          </button>
        )}
      </div>

      {/* Preset smart questions */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {PRESETS.map(p => (
          <button
            key={p}
            onClick={() => void ask(p)}
            disabled={loading || ctxLoading}
            style={{
              padding: '7px 13px', borderRadius: 99, border: `1px solid ${GOLD}44`,
              backgroundColor: `${GOLD}10`, color: GOLD, fontSize: 12, fontWeight: 600,
              cursor: loading || ctxLoading ? 'not-allowed' : 'pointer',
              opacity: ctxLoading ? 0.5 : 1, transition: 'opacity .15s',
            }}
          >{p}</button>
        ))}
      </div>

      {/* Chat area */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16, padding: '4px 0' }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', gap: 10, flexDirection: m.role === 'user' ? 'row-reverse' : 'row', alignItems: 'flex-start' }}>
            {/* Avatar */}
            <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, backgroundColor: m.role === 'user' ? `${GOLD}22` : '#1a1a1a', border: `1px solid ${m.role === 'user' ? GOLD + '66' : BORDER}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
              {m.role === 'user' ? '👤' : '🤖'}
            </div>
            {/* Bubble column */}
            <div style={{ maxWidth: '78%' }}>
              {/* Name + timestamp */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexDirection: m.role === 'user' ? 'row-reverse' : 'row' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: m.role === 'user' ? GOLD : 'rgba(255,255,255,0.55)' }}>
                  {m.role === 'user' ? 'คุณ' : 'Alan AI'}
                </span>
                <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>{fmtTime(m.ts)}</span>
              </div>
              {/* Bubble */}
              <div style={{ padding: '11px 15px', borderRadius: m.role === 'user' ? '14px 4px 14px 14px' : '4px 14px 14px 14px', backgroundColor: m.role === 'user' ? `${GOLD}14` : CARD, border: `1px solid ${m.role === 'user' ? GOLD + '33' : BORDER}`, fontSize: 13, lineHeight: 1.8, color: m.role === 'user' ? GOLD : 'rgba(255,255,255,0.85)' }}>
                {m.role === 'assistant' ? renderMdContent(m.content) : m.content}
              </div>
              {/* Copy button — assistant only */}
              {m.role === 'assistant' && (
                <button
                  onClick={() => copyMsg(m.content, i)}
                  style={{ marginTop: 4, fontSize: 10, color: 'rgba(255,255,255,0.55)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 4px' }}
                >
                  {copied === i ? '✓ คัดลอกแล้ว' : '📋 คัดลอก'}
                </button>
              )}
            </div>
          </div>
        ))}

        {/* Typing indicator */}
        {loading && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ width: 30, height: 30, borderRadius: '50%', backgroundColor: '#1a1a1a', border: `1px solid ${BORDER}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>🤖</div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.55)', marginBottom: 4 }}>Alan AI</div>
              <div style={{ padding: '12px 16px', borderRadius: '4px 14px 14px 14px', backgroundColor: CARD, border: `1px solid ${BORDER}`, display: 'flex', gap: 6, alignItems: 'center' }}>
                {[0, 1, 2].map(j => (
                  <div key={j} style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: GOLD, animation: `pulse 1.2s ease-in-out ${j * 0.2}s infinite` }} />
                ))}
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginLeft: 4 }}>Alan กำลังคิด...</span>
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input row */}
      <div style={{ display: 'flex', gap: 10 }}>
        <input data-filter aria-label="คำถามถึง Alan"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(input) } }}
          placeholder={ctxLoading ? 'กำลังโหลดข้อมูลธุรกิจ...' : 'ถาม Alan เกี่ยวกับธุรกิจร้านคุณ...'}
          disabled={loading || ctxLoading}
          style={{ flex: 1, padding: '12px 16px', borderRadius: 10, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 14 }}
        />
        <button
          onClick={() => void ask(input)}
          disabled={loading || !input.trim() || ctxLoading}
          style={{ padding: '12px 22px', borderRadius: 10, border: 'none', backgroundColor: GOLD, color: '#000', fontWeight: 700, fontSize: 14, cursor: loading || !input.trim() || ctxLoading ? 'not-allowed' : 'pointer', opacity: loading || !input.trim() || ctxLoading ? 0.6 : 1 }}
        >
          ถาม
        </button>
      </div>
    </div>
  )
}
function AITab() {
  type SubTab = 'alerts' | 'quests' | 'insights' | 'chat' | 'log' | 'settings'
  const [subTab, setSubTab] = useState<SubTab>('alerts')
  const SUB_TABS = [
    { key: 'alerts'   as const, label: '🚨 แจ้งเตือน' },
    { key: 'quests'   as const, label: '🎯 เควส' },
    { key: 'insights' as const, label: '📋 Insights' },
    { key: 'chat'     as const, label: '💬 ถาม Alan' },
    { key: 'log'      as const, label: '📊 Action Log' },
    { key: 'settings' as const, label: '⚙️ ตั้งค่า' },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {SUB_TABS.map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key)}
            style={{ padding: '8px 16px', borderRadius: 9, border: `1px solid ${subTab === t.key ? GOLD : BORDER}`, backgroundColor: subTab === t.key ? `${GOLD}18` : 'transparent', color: subTab === t.key ? GOLD : 'rgba(255,255,255,0.55)', fontWeight: subTab === t.key ? 700 : 400, fontSize: 13, cursor: 'pointer' }}>
            {t.label}
          </button>
        ))}
      </div>
      {subTab === 'alerts'   && <AlertsSection />}
      {subTab === 'quests'   && <QuestsSection />}
      {subTab === 'insights' && <InsightsSection />}
      {subTab === 'chat'     && <ChatSection />}
      {subTab === 'log'      && <ActionLogSection />}
      {subTab === 'settings' && <AISettingsSection />}
    </div>
  )
}

// ─── Audit Tab ─────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50

function AuditTab() {
  const [logs,         setLogs]         = useState<AuditLog[]>([])
  const [loading,      setLoading]      = useState(true)
  const [dateFrom,     setDateFrom]     = useState('')
  const [dateTo,       setDateTo]       = useState('')
  const [actionFilter, setActionFilter] = useState('all')
  const [staffFilter,  setStaffFilter]  = useState('')
  const [search,       setSearch]       = useState('')
  const [page,         setPage]         = useState(0)
  const [loadErr,      setLoadErr]      = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(2000)
    if (dateFrom) q = q.gte('created_at', dateFrom)
    if (dateTo)   q = q.lte('created_at', dateTo + 'T23:59:59')
    const { data, error } = await q
    setLoadErr(error ? dbErrorText(error) : null)
    setLogs((data as AuditLog[]) ?? [])
    setPage(0)
    setLoading(false)
  }, [dateFrom, dateTo])

  useEffect(() => { void load() }, [load])

  const filtered = logs.filter(l => {
    if (actionFilter !== 'all' && l.action !== actionFilter) return false
    if (staffFilter && !(l.staff_name ?? '').toLowerCase().includes(staffFilter.toLowerCase())) return false
    if (search) {
      const q = search.toLowerCase()
      const hay = `${l.table_name} ${l.record_id ?? ''} ${JSON.stringify(l.payload)} ${l.staff_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const pageRows   = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const actionColor = (a: string) =>
    a === 'insert' || a === 'insert_many' ? GREEN
    : a === 'update' || a === 'upsert'    ? GOLD
    : a === 'delete' || a === 'delete_match' ? RED
    : 'rgba(255,255,255,0.55)'

  function exportCSV() {
    const rows = [
      ['เวลา', 'พนักงาน', 'Action', 'ตาราง', 'Record ID', 'Payload'],
      ...filtered.map(l => [
        new Date(l.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Vientiane' }),
        l.staff_name ?? '',
        l.action,
        l.table_name,
        l.record_id ?? '',
        JSON.stringify(l.payload),
      ]),
    ]
    const csv  = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url; a.download = `audit_log_${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  if (loadErr) return (
    <div style={{ padding: '60px 0', textAlign: 'center' }}>
      <div style={{ fontSize: 14, color: RED, marginBottom: 14 }}>โหลดบันทึกการใช้งานไม่ได้: {loadErr}</div>
      <button onClick={() => void load()} style={{ padding: '8px 20px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}10`, color: GOLD, cursor: 'pointer' }}>ลองใหม่</button>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Filters row 1 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input data-filter aria-label="จากวันที่" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} placeholder="จากวันที่"
          style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 13 }} />
        <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13 }}>→</span>
        <input data-filter aria-label="ถึงวันที่" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} placeholder="ถึงวันที่"
          style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 13 }} />
        <select aria-label="กรองตามการกระทำ" value={actionFilter} onChange={e => { setActionFilter(e.target.value); setPage(0) }}
          style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 13, cursor: 'pointer' }}>
          <option value="all">ทุก Action</option>
          {['insert', 'update', 'delete', 'upsert', 'set_guide_places', 'insert_many', 'delete_match'].map(a => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      </div>
      {/* Filters row 2 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input data-filter aria-label="ค้นหาบันทึก" value={search} onChange={e => { setSearch(e.target.value); setPage(0) }} placeholder="🔍 ค้นหา..."
          style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 13, minWidth: 200 }} />
        <input data-filter aria-label="กรองตามพนักงาน" value={staffFilter} onChange={e => { setStaffFilter(e.target.value); setPage(0) }} placeholder="กรอง พนักงาน"
          style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${INPUT_BORDER}`, backgroundColor: CARD, color: '#fff', fontSize: 13, minWidth: 160 }} />
        {(dateFrom || dateTo || actionFilter !== 'all' || search || staffFilter) && (
          <button onClick={() => { setDateFrom(''); setDateTo(''); setActionFilter('all'); setSearch(''); setStaffFilter(''); setPage(0) }}
            style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 13 }}>
            ล้างทั้งหมด
          </button>
        )}
        <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginLeft: 4 }}>{filtered.length.toLocaleString()} รายการ</span>
        <button onClick={exportCSV}
          style={{ marginLeft: 'auto', padding: '8px 16px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}12`, color: GOLD, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
          ⬇ CSV
        </button>
      </div>

      {loading ? <LoadingSpinner /> : pageRows.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 60, color: 'rgba(255,255,255,0.55)' }}>ไม่พบรายการ</div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                  {['เวลา', 'พนักงาน', 'Action', 'ตาราง', 'Record ID', 'รายละเอียด'].map(h => (
                    <th key={h} style={{ padding: '8px 12px', textAlign: 'left', fontSize: 11, color: 'rgba(255,255,255,0.55)', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map(log => (
                  <tr key={log.id} style={{ borderBottom: `1px solid rgba(255,255,255,0.04)` }}>
                    <td style={{ padding: '9px 12px', color: 'rgba(255,255,255,0.55)', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {new Date(log.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Vientiane', dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td style={{ padding: '9px 12px', color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{log.staff_name ?? '—'}</td>
                    <td style={{ padding: '9px 12px' }}>
                      <span style={{ padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase', color: actionColor(log.action), backgroundColor: actionColor(log.action) + '18' }}>
                        {log.action}
                      </span>
                    </td>
                    <td style={{ padding: '9px 12px', color: 'rgba(255,255,255,0.65)' }}>{log.table_name}</td>
                    <td style={{ padding: '9px 12px', color: 'rgba(255,255,255,0.55)', fontFamily: 'monospace', fontSize: 11 }}>{log.record_id ? log.record_id.slice(0, 8) + '…' : '—'}</td>
                    <td style={{ padding: '9px 12px', color: 'rgba(255,255,255,0.55)', fontFamily: 'monospace', fontSize: 11, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {JSON.stringify(log.payload)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
                style={{ padding: '6px 14px', borderRadius: 7, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: page === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.6)', cursor: page === 0 ? 'default' : 'pointer', fontSize: 13 }}>
                ←
              </button>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>หน้า {page + 1} / {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
                style={{ padding: '6px 14px', borderRadius: 7, border: `1px solid ${BORDER}`, backgroundColor: 'transparent', color: page >= totalPages - 1 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.6)', cursor: page >= totalPages - 1 ? 'default' : 'pointer', fontSize: 13 }}>
                →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ─── Recipe Cost Tab → see components/cafe/RecipeCostTab.tsx ───────────────────

// ─── Nav + Main Layout ─────────────────────────────────────────────────────────

// Sidebar = the shared app menu (lib/app-nav.ts). Tabs not in it are hidden until fixed.

export default function CafeClient() {
  const [tab,     setTab]     = useState<Tab>('dashboard')
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set<Tab>(['dashboard']))
  const { solo, override }    = useSoloMode()
  const [navOpen, setNavOpen] = useState(false)

  // a tab that was opened stays mounted (hidden), so going back and forth keeps what was typed in it
  function showTab(t: Tab) {
    setTab(t)
    setNavOpen(false)
    setVisited(prev => { const next = new Set(prev); next.add(t); return next })
  }

  // each tab is a step in the browser's history, so Back returns to the one before
  function switchTab(t: Tab) {
    if (t !== tab) window.history.pushState(null, '', t === 'dashboard' ? '/cafe' : `/cafe?tab=${t}`)
    showTab(t)
  }

  useEffect(() => {
    const fromAddress = (): Tab => {
      const t = new URLSearchParams(window.location.search).get('tab')
      return t && CAFE_TABS.includes(t) ? t as Tab : 'dashboard'
    }
    const first = fromAddress()
    showTab(first)
    if (first === 'dashboard' && window.location.search.includes('tab=')) window.history.replaceState(null, '', '/cafe')
    const back = () => showTab(fromAddress())
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  // One page for every tab, so the browser tab name has to follow the open one. Next puts the page's own
  // name back at some point after loading (no event tells when), hence the observer.
  useEffect(() => {
    const title = `${cafeTabLabel(tab) ?? 'หลังบ้าน'} — Alan Cafe OS`
    const apply = () => { if (document.title !== title) document.title = title }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [tab])

  function tabWrap(id: Tab, node: React.ReactNode) {
    if (!visited.has(id)) return null
    return <div style={{ display: tab === id ? undefined : 'none' }}>{node}</div>
  }


  return (
    <div style={{ display: 'flex', minHeight: '100vh', backgroundColor: BLACK, color: '#fff', fontFamily: 'var(--font-body, Inter, sans-serif)' }}>
      <style>{`
        .cafe-menu-btn, .cafe-nav-backdrop, .cafe-bottom-strip { display: none; }
        /* room after the last card for the round button */
        .cafe-content-pad { padding-bottom: 104px !important; }
        /* wide enough on a computer that an amount and its sign stay on one line; a phone keeps two cards in a row */
        @media (min-width: 768px) { .cafe-kpis { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)) !important; } }
        @media (max-width: 767px) {
          .cafe-sidebar { position: fixed !important; left: 0; top: 0; height: 100dvh !important; z-index: 210; transform: translateX(-100%); visibility: hidden; transition: transform 0.2s, visibility 0s 0.2s; }
          .cafe-sidebar.open { transform: none; visibility: visible; transition: transform 0.2s; box-shadow: 0 0 40px rgba(0,0,0,0.6); }
          .cafe-nav-backdrop.open { display: block; position: fixed; inset: 0; z-index: 205; background: rgba(0,0,0,0.6); }
          .cafe-menu-btn { display: inline-flex; position: fixed; left: 16px; bottom: 14px; z-index: 190; }
          .cafe-bottom-strip { display: block; position: fixed; left: 0; right: 0; bottom: 0; height: 72px; z-index: 180; background: ${DARK}; border-top: 1px solid ${BORDER}; }
          .cafe-content-pad { padding: 20px 16px 96px !important; }
          .cafe-quick { bottom: 10px !important; right: 16px !important; }
          .cafe-stock-row { flex-wrap: wrap; }
          .cafe-stock-name { flex-basis: 45% !important; }
          .cafe-stock-actions { flex-direction: row !important; flex-wrap: wrap; width: 100%; }
          .cafe-stock-cost { width: 100%; display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; padding-left: 36px; }
        }
      `}</style>
      <div className={`cafe-nav-backdrop${navOpen ? ' open' : ''}`} onClick={() => setNavOpen(false)} />
      {/* ── Sidebar ── */}
      <div className={`cafe-sidebar${navOpen ? ' open' : ''}`} style={{ width: 220, flexShrink: 0, backgroundColor: DARK, borderRight: `1px solid ${BORDER}`, display: 'flex', flexDirection: 'column', padding: '32px 0', position: 'sticky', top: 0, height: '100vh', alignSelf: 'flex-start' }}>
        <div style={{ padding: '0 24px 32px' }}>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: 22, color: '#fff', letterSpacing: '-0.5px' }}>ALAN</div>
          <div style={{ fontSize: 11, color: GOLD, letterSpacing: '4px', textTransform: 'uppercase' }}>CAFE OS</div>
        </div>
        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0, scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.15) transparent' }}>
          <AppNav currentTab={tab} onCafeTab={t => switchTab(t as Tab)} />
        </div>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column' }}>
          {/* Solo mode hint */}
          {solo && (
            <div style={{ padding: '8px 16px 0' }}>
              <div style={{
                padding: '8px 12px', borderRadius: 8,
                backgroundColor: `${GOLD}0a`,
                border: `1px solid ${GOLD}22`,
              }}>
                <div style={{ fontSize: 10, color: `${GOLD}88`, marginBottom: 4 }}>โหมดร้านคนเดียว</div>
                <button
                  onClick={override}
                  style={{
                    fontSize: 11, color: GOLD, background: 'none', border: 'none',
                    cursor: 'pointer', padding: 0, fontFamily: 'inherit', textAlign: 'left',
                  }}
                >
                  เปิดเมนูทีมงาน →
                </button>
              </div>
            </div>
          )}
          <div style={{ borderTop: '1px solid rgba(201,168,76,0.1)' }}>
            <AvatarDropdown solo={solo} />
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        <TodayStatsBar />
        <div className="cafe-content-pad" style={{ padding: '40px 40px', flex: 1 }}>
        <button className="cafe-menu-btn" onClick={() => setNavOpen(true)} style={{
          alignItems: 'center', gap: 8, padding: '10px 14px', minHeight: 44,
          backgroundColor: DARK, border: `1px solid ${BORDER}`, borderRadius: 10,
          color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
        }}>☰ ไปหน้าอื่น</button>
        <div className="cafe-bottom-strip" />
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#fff', lineHeight: 1 }}>{cafeTabLabel(tab)}</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 6 }}>Alan Cafe OS — Admin</div>
        </div>
        {tabWrap('dashboard',   <DashboardTab />)}
        {tabWrap('menu',        <Suspense fallback={<LoadingSpinner />}><LazyMenuTab onSwitchToRecipeCost={() => switchTab('recipe-cost')} /></Suspense>)}
        {tabWrap('categories',  <CategoriesTab />)}
        {tabWrap('stock',       <Suspense fallback={<LoadingSpinner />}><LazyStockTab /></Suspense>)}
        {tabWrap('settings',    <SettingsTab />)}
        {tabWrap('staff',       <Suspense fallback={<LoadingSpinner />}><LazyStaffTab /></Suspense>)}
        {tabWrap('schedule',    <Suspense fallback={<LoadingSpinner />}><LazyScheduleTab /></Suspense>)}
        {tabWrap('customers',   <Suspense fallback={<LoadingSpinner />}><LazyCustomersTab /></Suspense>)}
        {tabWrap('finance',     <Suspense fallback={<LoadingSpinner />}><LazyFinanceTab /></Suspense>)}
        {tabWrap('ai',          <AITab />)}
        {tabWrap('audit',       <AuditTab />)}
        {tabWrap('recipe-cost', <Suspense fallback={<LoadingSpinner />}><LazyRecipeCostTab /></Suspense>)}
        </div>
      </div>
    </div>
  )
}
