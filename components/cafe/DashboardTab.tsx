'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAuth } from '@/contexts/AuthContext'
import { fetchSalesSummary, laoDate, marginPct, type SalesSummary } from '@/lib/sales-summary'
import { Badge, DonutChart, LoadingSpinner, SectionCard, currentHourVientiane, fmtHour, fmtK, fmtLAK, type CustomStat, type DonutEntry, type HourlySale, type QueuePerf, type StockVal } from '@/components/cafe/shared'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { greeting } from '@/lib/greeting'
import { WelcomeBanner } from '@/components/cafe/WelcomeBanner'
import { GettingStartedChecklist } from '@/components/cafe/GettingStartedChecklist'
import { BAD, CARD, LINE, MAIN, OK, RAISED, WARN, tint } from '@/lib/site-colors'

// shown where a figure could not be read, so a failure never looks like 0 or "no sales"
const UNREAD = 'อ่านไม่ได้'

function Unread() {
  return <div style={{ fontSize: 13, color: BAD, padding: '12px 0' }}>{UNREAD} ลองโหลดหน้านี้ใหม่</div>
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
  const pctColor = hasPct ? (change >= 0 ? OK : BAD) : undefined
  const pctLabel = hasPct
    ? `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}% จากเมื่อวาน`
    : undefined

  return (
    <div style={{
      backgroundColor: accent ? tint(MAIN, 5) : CARD,
      border: `1px solid ${warn ? tint(BAD, 33) : accent ? tint(MAIN, 27) : LINE}`,
      borderRadius: 12, padding: '18px 20px',
      display: 'flex', flexDirection: 'column', gap: 5, position: 'relative',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
        <div style={{ fontSize: 14, color: 'var(--site-sec)' }}>{label}</div>
        {tooltip && (
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <span
              onMouseEnter={() => setTipOpen(true)}
              onMouseLeave={() => setTipOpen(false)}
              style={{ fontSize: 11, color: 'var(--site-sec)', cursor: 'help', userSelect: 'none', lineHeight: 1 }}
            >?</span>
            {tipOpen && (
              <div style={{
                position: 'absolute', bottom: 'calc(100% + 6px)', right: 0,
                backgroundColor: 'var(--site-card)', border: '1px solid var(--site-line)',
                borderRadius: 8, padding: '8px 12px', fontSize: 12, color: 'var(--site-sec)',
                minWidth: 180, maxWidth: 240, zIndex: 200, pointerEvents: 'none',
                whiteSpace: 'normal', lineHeight: 1.55, boxShadow: '0 4px 16px rgba(20, 32, 29, 0.18)',
              }}>
                {tooltip}
              </div>
            )}
          </div>
        )}
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, color: accent ? MAIN : warn ? BAD : 'var(--site-text)', lineHeight: 1.1, letterSpacing: '-0.5px' }}>{value}</div>
      {pctLabel && <div style={{ fontSize: 12, fontWeight: 600, color: pctColor }}>{pctLabel}</div>}
      {sub && !pctLabel && <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>{sub}</div>}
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

export default function DashboardTab() {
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
        <div role="alert" style={{ padding: '12px 16px', backgroundColor: 'color-mix(in srgb, var(--site-warn) 10%, transparent)', border: `1px solid ${tint(MAIN, 27)}`, borderRadius: 8, fontSize: 13, color: MAIN }}>
          โหลดตัวเลขหน้านี้ไม่ครบ ช่องที่เขียนว่า &quot;{UNREAD}&quot; ไม่ใช่ยอด 0: {salesErr ?? rpcErr}
        </div>
      )}

      {/* Personalized greeting */}
      <div style={{ fontSize: 14, color: 'var(--site-sec)', fontStyle: 'italic', marginBottom: 16 }}>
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
            backgroundColor: CARD, border: `1px solid ${LINE}`,
            textDecoration: 'none', transition: 'border-color 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = tint(MAIN, 53) }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = LINE }}
          >
            <div style={{ fontSize: 22, marginBottom: 6 }}>{icon}</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--site-text)', marginBottom: 2 }}>{title}</div>
            <div style={{ fontSize: 11, color: 'var(--site-sec)' }}>{sub}</div>
          </a>
        ))}
      </div>

      {/* ── Period selector ── */}
      <div style={{ display: 'flex', gap: 8 }}>
        {(Object.keys(PERIODS) as Period[]).map(p => (
          <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)} style={{
            padding: '6px 18px', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600,
            border: `1px solid ${period === p ? MAIN : LINE}`,
            backgroundColor: period === p ? tint(MAIN, 9) : 'transparent',
            color: period === p ? MAIN : 'var(--site-sec)',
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
        <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>
          ลูกค้าสั่งแบบไหน สต็อก และช่วงเวลาที่ขาย ดูย้อนเฉพาะเมื่อวานไม่ได้ กด “วันนี้” หรือ “7 วัน”
        </div>
      )}

      {/* ── Section 2: Hourly Sales Chart (one day only) ── */}
      {oneDay && <SectionCard title={`ยอดขายรายชั่วโมง — ${periodLabel}`}>
        {!hourly ? <Unread /> : chartData.length === 0 || chartData.every(d => d.sales === 0) ? (
          <div style={{ position: 'relative', height: 200 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', height: 180, gap: 6, padding: '0 8px' }}>
              {[14, 8, 22, 12, 18, 6, 16, 20, 10, 14, 22, 16, 8, 18, 12, 20, 10].map((h, i) => (
                <div key={i} style={{ flex: 1, height: h, borderRadius: '3px 3px 0 0', backgroundColor: MAIN, opacity: 0.12 }} />
              ))}
            </div>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>{period === 'today' ? 'เริ่มขายเพื่อดูกราฟยอดขายรายชั่วโมง' : 'เมื่อวานไม่มียอดขายช่วง 06-22 น.'}</div>
            </div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barSize={22}>
              <CartesianGrid strokeDasharray="2 4" stroke="var(--site-line)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--site-sec)', fontSize: 11 }}
                axisLine={false} tickLine={false}
                interval={1}
              />
              <YAxis
                tick={{ fill: 'var(--site-sec)', fontSize: 10 }}
                axisLine={false} tickLine={false}
                tickFormatter={fmtK}
                width={42}
              />
              <Tooltip
                cursor={{ fill: 'var(--site-raised)' }}
                contentStyle={{ backgroundColor: 'var(--site-card)', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: MAIN, fontWeight: 700 }}
                formatter={(v, name) => name === 'sales'
                  ? [fmtLAK(Number(v)), 'ยอดขาย']
                  : [String(v), 'orders']}
              />
              <Bar dataKey="sales" radius={[4, 4, 0, 0]}>
                {chartData.map((d, i) => (
                  <Cell
                    key={i}
                    fill={d.isCurrent ? OK : d.sales > 0 ? MAIN : tint(MAIN, 53)}
                    fillOpacity={d.isCurrent ? 0.9 : d.sales > 0 ? 0.85 : 0.2}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
        <div style={{ display: 'flex', gap: 16, marginTop: 10, fontSize: 11, color: 'var(--site-sec)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: MAIN, display: 'inline-block' }} />
            ยอดขาย (กีบ)
          </span>
          {peakHourData && peakHourData.order_count > 0 && (
            <span>ขายดีสุด: <strong style={{ color: MAIN }}>{fmtHour(peakHourData.hour)}</strong> ({peakHourData.order_count} บิล)</span>
          )}
        </div>
      </SectionCard>}

      {/* ── Section 3: Menu Performance Table ── */}
      <SectionCard title={`ยอดขายแยกตามเมนู — ${periodLabel}${sales ? ` (${menu.length} รายการ)` : ''}`}>
        {!sales ? <Unread /> : menu.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 0' }}>
            <div style={{ fontSize: 13, color: 'var(--site-sec)', marginBottom: 10 }}>ยังไม่มีออเดอร์ในช่วงเวลานี้</div>
            <a href="/pos" style={{ fontSize: 12, color: MAIN, textDecoration: 'none', fontWeight: 600 }}>→ เปิดหน้าขาย</a>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${LINE}` }}>
                  {['#', 'เมนู', 'จำนวน', 'ยอดขาย', 'กำไรขั้นต้น', 'กำไร %'].map((h, i) => (
                    <th key={h} style={{
                      padding: '8px 12px', textAlign: i <= 1 ? 'left' : 'right',
                      fontSize: 11, color: 'var(--site-sec)', fontWeight: 600,
                      
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {menu.map((row, i) => {
                  const pct = marginPct(row)
                  const lowMargin = pct !== null && pct < 30
                  const marginColor = pct === null ? 'var(--site-sec)' : pct >= 50 ? OK : pct >= 30 ? MAIN : WARN
                  return (
                    <tr key={row.recipe_id ?? 'deleted'} style={{
                      borderBottom: '1px solid var(--site-line)',
                      backgroundColor: i % 2 === 0 ? 'transparent' : 'var(--site-raised)',
                    }}>
                      <td style={{ padding: '10px 12px', color: i < 3 ? MAIN : 'var(--site-sec)', fontWeight: i < 3 ? 800 : 400, width: 32 }}>{i + 1}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--site-text)', fontWeight: 500 }}>{row.product_name}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--site-sec)', fontVariantNumeric: 'tabular-nums' }}>{row.qty}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--site-text)', fontVariantNumeric: 'tabular-nums' }}>{fmtLAK(row.net)}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: row.profit === null ? 'var(--site-sec)' : row.profit < 0 ? BAD : OK, fontVariantNumeric: 'tabular-nums' }}>
                        {row.profit === null ? 'ไม่มีข้อมูลต้นทุน' : fmtLAK(row.profit)}
                        {row.profit !== null && row.items_without_cost > 0 && (
                          <div style={{ fontSize: 11, color: 'var(--site-sec)' }}>ไม่รวม {row.items_without_cost} รายการที่ไม่มีต้นทุน</div>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                          <span style={{ color: marginColor, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {pct === null ? '—' : `${pct.toFixed(1)}%`}
                          </span>
                          {lowMargin && <Badge label="ต่ำ" bg={tint(WARN, 13)} color={WARN} />}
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
            colors={[MAIN, 'var(--site-river)', 'color-mix(in srgb, var(--site-river) 30%, transparent)', 'var(--site-mute)']}
          />
          <DonutChart
            title="อุณหภูมิ"
            data={tempData}
            colors={['var(--site-warn)', 'var(--site-info)', 'var(--site-warn)', 'var(--site-mute)']}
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
                <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 4 }}>มูลค่าสต็อกรวม</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: MAIN }}>{sval ? fmtLAK(sval.total_value) : UNREAD}</div>
              </div>
              {(sval?.low_count ?? 0) > 0 && (
                <Badge label={`${sval?.low_count} ใกล้หมด`} bg={tint(BAD, 13)} color={BAD} />
              )}
            </div>

            <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
              <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 10 }}>
                วัตถุดิบที่ใช้มากสุดวันนี้
              </div>
              {!sval ? <Unread /> : sval.top_used.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>ยังไม่มีข้อมูล</div>
              ) : (
                sval.top_used.map((item, i) => (
                  <div key={item.name} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '7px 0',
                    borderBottom: i < sval.top_used.length - 1 ? '1px solid var(--site-line)' : 'none',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 16, fontWeight: 900, color: i === 0 ? MAIN : 'var(--site-sec)', width: 20 }}>{i + 1}</span>
                      <span style={{ fontSize: 13, color: 'var(--site-text)' }}>{item.name}</span>
                    </div>
                    <span style={{ fontSize: 13, color: MAIN, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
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
              backgroundColor: RAISED, borderRadius: 10, padding: '16px 20px',
              border: `1px solid ${tint(MAIN, 13)}`,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 4 }}>ชั่วโมงที่ขายดีสุด</div>
                <div style={{ fontSize: 36, fontWeight: 900, color: MAIN, letterSpacing: '-1px', lineHeight: 1 }}>
                  {qperf ? fmtHour(qperf.peak_hour) : <Unread />}
                </div>
              </div>
              <div style={{
                width: 64, height: 64, borderRadius: '50%',
                border: `3px solid ${tint(MAIN, 27)}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 28,
              }}>
                ⏰
              </div>
            </div>

            {/* Stats grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ backgroundColor: RAISED, borderRadius: 8, padding: '12px 14px' }}>
                <div style={{ fontSize: 10, color: 'var(--site-sec)', marginBottom: 4 }}>บิลวันนี้</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--site-text)' }}>{hourly ? hourly.reduce((n, h) => n + h.order_count, 0) : <Unread />}</div>
              </div>
              <div style={{ backgroundColor: RAISED, borderRadius: 8, padding: '12px 14px' }}>
                <div style={{ fontSize: 10, color: 'var(--site-sec)', marginBottom: 4 }}>เฉลี่ยบิลต่อชั่วโมง</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--site-text)' }}>{qperf?.orders_per_hour ?? <Unread />}</div>
              </div>
            </div>

            {/* Mini hourly bar preview */}
            {chartData.length > 0 && (
              <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
                <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 8,  }}>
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
                          backgroundColor: d.isCurrent ? OK
                            : d.order_count > 0 ? MAIN
                            : 'var(--site-raised)',
                          opacity: d.hour === qperf?.peak_hour ? 1 : 0.65,
                          transition: 'height .3s',
                        }}
                      />
                    )
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 9, color: 'var(--site-sec)' }}>
                  <span>06h</span><span>12h</span><span>18h</span><span>22h</span>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      </div>}
    </div>
  )
}
