'use client'

import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { fetchSalesSummary, laoDate } from '@/lib/sales-summary'

export type TodayStats = {
  orderCount:      number
  revenueLak:      number
  cupsServed:      number
  lastOrderAt:     string | null  // raw created_at_vt string from RPC
  avgOrderValue:   number
  topItem:         string | null
  topItemQty:      number
  peakHour:        number | null
  newCustomers:    number
  yesterdayRevenue: number
  weekAgoRevenue:  number
}

type RawOrder = {
  id:            string
  queue_number:  number
  status:        string
  total_lak:     number
  customer_name: string | null
  created_at_vt: string
  items:         { name: string; qty: number }[]
}

// Format LAK compactly: 456000 → "456K ₭"
export function fmtLakShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M ₭`
  if (n >= 1_000)     return `${Math.round(n / 1_000)}K ₭`
  return `${n} ₭`
}

// Parse the created_at_vt string returned by get_today_orders RPC.
// It may be an ISO string, a "HH:MM" time string, or a locale-formatted time.
export function parseVTETime(vt: string): Date {
  // Try ISO first (most likely)
  const d = new Date(vt)
  if (!isNaN(d.getTime())) return d

  // Try "HH:MM" or "H:MM" — assume today in VTE
  const m = vt.match(/^(\d{1,2}):(\d{2})/)
  if (m) {
    const now = new Date()
    const vteBase = now.getTime() + 7 * 3600_000
    const midnight = Math.floor(vteBase / 86_400_000) * 86_400_000
    return new Date(midnight + Number(m[1]) * 3600_000 + Number(m[2]) * 60_000 - 7 * 3600_000)
  }

  return new Date()
}

export function fmtTimeAgo(vt: string | null): string {
  if (!vt) return '—'
  const diff = (Date.now() - parseVTETime(vt).getTime()) / 60_000
  if (diff < 1)  return 'เมื่อกี้'
  if (diff < 60) return `${Math.round(diff)} นาทีก่อน`
  return `${Math.round(diff / 60)} ชม. ก่อน`
}

export function pctVsYesterday(today: number, yesterday: number): { pct: number; up: boolean } | null {
  if (yesterday === 0) return null
  const pct = Math.round(((today - yesterday) / yesterday) * 100)
  return { pct: Math.abs(pct), up: pct >= 0 }
}

export async function fetchTodayStats(): Promise<TodayStats> {
  // bills are readable only by a signed-in member of the shop (081); a failure throws instead of
  // showing zeros that look like a day without sales
  const [{ data: rawData, error: rpcErr }, summary] = await Promise.all([
    authClient.rpc('get_today_orders'),
    fetchSalesSummary(laoDate(7), laoDate()),
  ])
  if (rpcErr) throw new Error(dbErrorText(rpcErr))
  const paid = ((rawData ?? []) as RawOrder[]).filter(o => o.status === 'paid')

  // get_today_orders is newest first
  const lastOrderAt = paid[0]?.created_at_vt ?? null

  // top item + peak hour come from the bill list; every sum comes from sales_summary
  const itemCounts: Record<string, number> = {}
  const hourCounts: Record<number, number> = {}
  for (const order of paid) {
    for (const item of (order.items ?? [])) {
      const name = item.name ?? 'เมนูที่ลบแล้ว'
      itemCounts[name] = (itemCounts[name] ?? 0) + Number(item.qty ?? 1)
    }
    const h = Number(parseVTETime(order.created_at_vt).toLocaleString('en-GB', { hour: '2-digit', timeZone: 'Asia/Vientiane' }))
    hourCounts[h] = (hourCounts[h] ?? 0) + 1
  }
  const topEntry      = Object.entries(itemCounts).sort((a, b) => b[1] - a[1])[0]
  const peakHourEntry = Object.entries(hourCounts).sort((a, b) => b[1] - a[1])[0]

  const { days } = summary
  const today = days[days.length - 1]

  return {
    orderCount:       today.bills,
    revenueLak:       today.net,
    cupsServed:       today.items,
    lastOrderAt,
    avgOrderValue:    today.bills > 0 ? Math.round(today.net / today.bills) : 0,
    topItem:          topEntry?.[0] ?? null,
    topItemQty:       topEntry?.[1] ?? 0,
    peakHour:         peakHourEntry ? Number(peakHourEntry[0]) : null,
    newCustomers:     0,
    yesterdayRevenue: days[days.length - 2].net,
    weekAgoRevenue:   days[0].net,
  }
}
