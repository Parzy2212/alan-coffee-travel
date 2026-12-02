'use client'

import { useEffect, useState, useRef } from 'react'
import { supabase } from '@/lib/supabase'

// ─── Types ────────────────────────────────────────────────────────────────────

// rows of get_queue_display() (081): key is an opaque per-bill value, not the bill id
type QueueItem = {
  name: string | null
  qty: number
  temp: 'hot' | 'iced' | null
  sweetness: 'none' | 'less' | 'normal' | 'more' | null
  extra_shots: number
}

type QueueOrder = {
  key: string
  queue_number: number
  queue_status: 'waiting' | 'making' | 'ready'
  customer_name: string | null
  items: QueueItem[]
}

type QueueSettings = {
  shop_name: string
  queue_ticker_text: string
}

// ─── Constants ────────────────────────────────────────────────────────────────

const GOLD  = '#c9a84c'
const GREEN = '#4cba7f'
const BLACK = '#0a0a0a'

// Shop facts (Wi-Fi name, pick-up rules) go in ตั้งค่าร้าน > queue ticker text, not here.
const DEFAULT_TICKER =
  'ยินดีต้อนรับสู่ Alan Coffee & Travel — Welcome to Alan Coffee & Travel   •   ' +
  'ขอบคุณที่ใช้บริการ — Thank you for visiting!'

const GRAY = '#a3aab5'
const RED  = '#e05555'

const POLL_MS = 5000

const TEMP_TAG = {
  hot:  { label: 'ร้อน', bg: '#5a2a1a', fg: '#ffb38a' },
  iced: { label: 'เย็น', bg: '#16324a', fg: '#8fd0ff' },
} as const

// 'normal' is the default and is left off the card (owner-approved mockup 2026-12-01)
const SWEETNESS_LABEL: Record<NonNullable<QueueItem['sweetness']>, string | null> = {
  none: 'ไม่หวาน', less: 'หวานน้อย', normal: null, more: 'หวานมาก',
}

const COLUMNS = [
  { status: 'waiting', en: 'Ordered', th: 'รับออเดอร์แล้ว', lo: 'ຮັບອໍເດີ້ແລ້ວ', color: GRAY },
  { status: 'making',  en: 'Making',  th: 'กำลังทำ',       lo: 'ກຳລັງເຮັດ',    color: GOLD },
  { status: 'ready',   en: 'Ready',   th: 'พร้อมแล้ว',      lo: 'ພ້ອມແລ້ວ',     color: GREEN },
] as const

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtQueue(n: number): string {
  return '#' + String(n).padStart(3, '0')
}

// "Wed 25 Nov 2026" in every browser (en-GB alone writes "Sept" in current ICU).
function fmtDate(d: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Vientiane' })
      .formatToParts(d).map(p => [p.type, p.value]),
  )
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`
}

function playBeep() {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, ctx.currentTime)
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.15)
    gain.gain.setValueAtTime(0.35, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7)
    osc.start(ctx.currentTime)
    osc.stop(ctx.currentTime + 0.7)
  } catch { /* Web Audio unavailable */ }
}

// ─── Order Card ───────────────────────────────────────────────────────────────

function OrderCard({
  order, color, isNew,
}: {
  order: QueueOrder
  color: string
  isNew: boolean
}) {
  return (
    <div style={{
      padding: '18px 20px',
      borderRadius: 14,
      border: `2px solid ${color}${isNew ? '99' : '44'}`,
      backgroundColor: `${color}${isNew ? '18' : '0c'}`,
      boxShadow: isNew ? `0 0 28px ${color}33` : 'none',
      transition: 'box-shadow 1.2s ease, background-color 1.2s ease, border-color 1.2s ease',
      animation: 'queueSlideIn 0.35s cubic-bezier(0.22,1,0.36,1)',
      minWidth: 'min(100%, clamp(180px, 22vw, 280px))',
      maxWidth: '100%',
      flex: '0 0 auto',
      overflowWrap: 'anywhere',
    }}>
      {/* Queue number */}
      <div style={{
        fontFamily: 'var(--font-heading)',
        fontSize: 'clamp(44px, 5.5vw, 80px)',
        fontWeight: 900,
        color,
        letterSpacing: '-2px',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1,
        userSelect: 'none',
      }}>
        {fmtQueue(order.queue_number)}
      </div>

      {/* Customer name */}
      {order.customer_name && (
        <div style={{
          fontSize: 'clamp(12px, 1.3vw, 17px)',
          fontWeight: 600,
          color: 'rgba(255,255,255,0.75)',
          marginTop: 8,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {order.customer_name}
        </div>
      )}

      {/* Divider */}
      {order.items.length > 0 && (
        <div style={{ height: 1, backgroundColor: `${color}30`, margin: '10px 0' }} />
      )}

      {/* Items */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {order.items.map((item, i) => {
          const tag = item.temp ? TEMP_TAG[item.temp] : null
          const opts = [
            item.sweetness ? SWEETNESS_LABEL[item.sweetness] : null,
            item.extra_shots > 0 ? `+${item.extra_shots} shot` : null,
          ].filter((o): o is string => o !== null)
          return (
            <div key={i} style={{ fontSize: 'clamp(12px, 1.15vw, 16px)', color: `${color}cc`, lineHeight: 1.5 }}>
              <span style={{ fontWeight: 800 }}>{item.qty}×</span>{' '}
              {item.name ?? '—'}
              {tag && (
                <span style={{ fontSize: '0.8em', fontWeight: 700, padding: '1px 7px', borderRadius: 9, marginLeft: 6, backgroundColor: tag.bg, color: tag.fg, whiteSpace: 'nowrap' }}>
                  {tag.label}
                </span>
              )}
              {opts.length > 0 && (
                <span style={{ color: 'rgba(255,255,255,0.45)', fontSize: '0.87em' }}>
                  {' '}· {opts.join(' · ')}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Column ───────────────────────────────────────────────────────────────────

function QueueColumn({
  orders, color, newIds, last, loaded,
}: {
  orders: QueueOrder[]
  color: string
  newIds: Set<string>
  last: boolean
  loaded: boolean
}) {
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [orders.length])
  return (
    <div
      className="queue-col"
      style={{
        flex: 1,
        minWidth: 0,
        position: 'relative',
        borderRight: last ? undefined : '1px solid rgba(255,255,255,0.06)',
        padding: '24px 20px',
        overflowY: 'auto',
        scrollbarWidth: 'none',
        msOverflowStyle: 'none',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 16,
        alignContent: 'flex-start',
      } as React.CSSProperties}
    >
      {orders.length === 0
        ? loaded && <EmptySlot />
        : orders.map(o => <OrderCard key={o.key} order={o} color={color} isNew={newIds.has(o.key)} />)
      }
      <div ref={endRef} />
    </div>
  )
}

// ─── Empty State ──────────────────────────────────────────────────────────────

// shown only after the first successful poll, so an empty column never flashes while loading
function EmptySlot() {
  return (
    <div style={{
      position: 'absolute', inset: 0, pointerEvents: 'none', userSelect: 'none',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      textAlign: 'center', color: 'rgba(255,255,255,0.6)', padding: '0 8px',
    }}>
      <div style={{ fontSize: 'clamp(13px, 1.3vw, 20px)', fontWeight: 800, letterSpacing: '2px', textTransform: 'uppercase' }}>
        No orders
      </div>
      <div style={{ marginTop: 4, fontSize: 'clamp(11px, 1vw, 15px)', fontWeight: 600 }}>
        ยังไม่มีคิว · ຍັງບໍ່ມີຄິວ
      </div>
    </div>
  )
}

const NO_IDS: Set<string> = new Set()

// ─── Main Component ───────────────────────────────────────────────────────────

export default function QueueClient() {
  const [orders,   setOrders]   = useState<QueueOrder[]>([])
  const [settings, setSettings] = useState<QueueSettings | null>(null)
  const [now,      setNow]      = useState<Date | null>(null)
  const [newlyReadyIds, setNewlyReadyIds] = useState<Set<string>>(new Set())
  const [pollFailed, setPollFailed] = useState(false)
  const [loaded,     setLoaded]     = useState(false)

  const fetchCountRef     = useRef(0)
  const prevReadyIdsRef   = useRef<Set<string>>(new Set())

  // Live clock
  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  // Load settings
  useEffect(() => {
    supabase.rpc('get_site_settings').then(({ data }) => {
      if (data) {
        setSettings({
          shop_name:          (data.shop_name as string) || 'ALAN COFFEE',
          queue_ticker_text:  (data.queue_ticker_text as string) || '',
        })
      }
    })
  }, [])

  // The screen has no sign-in, and anon can't read orders or their realtime feed (081), so it polls
  // get_queue_display(). The next poll is scheduled only after the previous one finishes, so slow
  // answers never stack up; a failed poll keeps the last good list on screen.
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let failed = false

    async function poll() {
      const { data, error } = await supabase.rpc('get_queue_display')
      if (cancelled) return
      if (error) {
        if (!failed) console.error('[queue] get_queue_display:', error.message)
        failed = true
        setPollFailed(true)
      } else {
        failed = false
        setPollFailed(false)
        setOrders((data as QueueOrder[] | null) ?? [])
        setLoaded(true)
        fetchCountRef.current += 1
      }
      timer = setTimeout(poll, POLL_MS)
    }

    poll()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [])

  const waiting = orders.filter(o => o.queue_status === 'waiting')
  const making  = orders.filter(o => o.queue_status === 'making')
  const ready   = orders.filter(o => o.queue_status === 'ready')
  const byStatus = { waiting, making, ready }

  // Beep + mark newly ready
  useEffect(() => {
    const currentIds = new Set(ready.map(o => o.key))
    if (fetchCountRef.current > 1) {
      const newIds: string[] = []
      for (const id of currentIds) {
        if (!prevReadyIdsRef.current.has(id)) { newIds.push(id); playBeep() }
      }
      if (newIds.length > 0) {
        setNewlyReadyIds(prev => {
          const next = new Set(prev)
          newIds.forEach(id => next.add(id))
          return next
        })
        // Remove glow after 3 s
        setTimeout(() => {
          setNewlyReadyIds(prev => {
            const next = new Set(prev)
            newIds.forEach(id => next.delete(id))
            return next
          })
        }, 3000)
      }
    }
    prevReadyIdsRef.current = currentIds
  }, [ready])

  const shopName   = settings?.shop_name ?? 'ALAN COFFEE'
  const tickerText = settings?.queue_ticker_text || DEFAULT_TICKER
  const tickerFull = tickerText + '   •   ' + tickerText + '   •   '

  const timeStr = now
    ? now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Vientiane' })
    : ''
  const dateStr = now
    ? fmtDate(now)
    : ''

  const firstLetter = shopName.trim()[0]?.toUpperCase() ?? 'A'

  return (
    <div style={{
      display: 'flex', height: '100vh',
      backgroundColor: BLACK, color: '#fff',
      fontFamily: 'var(--font-body, Inter, sans-serif)',
      overflow: 'hidden',
    }}>
      <style>{`
        @keyframes queue-ticker {
          0%   { transform: translateX(0) }
          100% { transform: translateX(-50%) }
        }
        @keyframes queueSlideIn {
          from { opacity: 0; transform: translateY(-14px) scale(0.95); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        .queue-ticker-track {
          display: inline-block;
          white-space: nowrap;
          animation: queue-ticker 32s linear infinite;
        }
        .queue-col::-webkit-scrollbar { display: none; }
      `}</style>

      {/* ── LEFT PANEL (28%) — Shop identity ─────────────────────────────── */}
      <div style={{
        width: '28%', flexShrink: 0,
        display: 'flex', flexDirection: 'column',
        borderRight: `2px solid ${GOLD}22`,
        backgroundColor: '#060606',
      }}>
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          padding: '40px 28px', gap: 0, textAlign: 'center',
        }}>
          {/* Logo circle */}
          <div style={{
            width: 'clamp(72px, 9vw, 120px)',
            height: 'clamp(72px, 9vw, 120px)',
            borderRadius: '50%',
            border: `3px solid ${GOLD}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 22,
          }}>
            <span style={{
              fontFamily: 'var(--font-heading)', fontWeight: 900,
              fontSize: 'clamp(26px, 4vw, 50px)', color: GOLD, lineHeight: 1,
            }}>
              {firstLetter}
            </span>
          </div>

          {/* Shop name */}
          <div style={{
            fontFamily: 'var(--font-heading)', fontWeight: 900,
            fontSize: 'clamp(20px, 3vw, 42px)', color: '#fff',
            letterSpacing: '-1px', lineHeight: 1.1,
          }}>
            {shopName.toUpperCase()}
          </div>

          {/* Divider */}
          <div style={{ width: 48, height: 2, backgroundColor: `${GOLD}44`, margin: '22px 0' }} />

          {/* Date */}
          <div style={{
            color: 'rgba(255,255,255,0.4)',
            fontSize: 'clamp(10px, 1.1vw, 15px)', lineHeight: 1.9,
            marginBottom: 12,
          }}>
            {dateStr}
          </div>

          {/* Time */}
          <div style={{
            fontFamily: 'var(--font-heading)',
            fontSize: 'clamp(36px, 5.5vw, 76px)',
            fontWeight: 900, color: GOLD,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-2px', lineHeight: 1,
            marginBottom: 24,
          }}>
            {timeStr}
          </div>

          {/* Divider */}
          <div style={{ width: 48, height: 2, backgroundColor: `${GOLD}44`, marginBottom: 16 }} />

          <div style={{
            color: 'rgba(255,255,255,0.15)', fontSize: 'clamp(8px, 0.9vw, 12px)',
            letterSpacing: '4px', textTransform: 'uppercase',
          }}>
            QUEUE DISPLAY
          </div>
        </div>

        {/* Ticker */}
        <div style={{
          height: 50, flexShrink: 0,
          backgroundColor: `${GOLD}10`,
          borderTop: `1px solid ${GOLD}28`,
          display: 'flex', alignItems: 'center',
          overflow: 'hidden',
        }}>
          <span className="queue-ticker-track" style={{
            fontSize: 'clamp(11px, 1.1vw, 14px)',
            color: `${GOLD}aa`,
          }}>
            {tickerFull}
          </span>
        </div>
      </div>

      {/* ── RIGHT PANEL (72%) — Queue columns ─────────────────────────────── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

        {/* Column headers */}
        <div style={{
          display: 'flex', flexShrink: 0,
          borderBottom: '1px solid rgba(255,255,255,0.07)',
          backgroundColor: '#0d0d0d',
        }}>
          {COLUMNS.map((c, i) => {
            const count = byStatus[c.status].length
            return (
              <div key={c.status} style={{
                flex: 1, minWidth: 0, padding: '16px 8px', textAlign: 'center',
                borderRight: i < COLUMNS.length - 1 ? '1px solid rgba(255,255,255,0.07)' : undefined,
              }}>
                <div style={{
                  fontSize: 'clamp(15px, 1.7vw, 26px)', fontWeight: 800,
                  letterSpacing: '2px', textTransform: 'uppercase', color: c.color,
                }}>
                  {c.en}
                  {count > 0 && (
                    <span style={{ marginLeft: 10, fontSize: '0.75em', color: `${c.color}99`, fontVariantNumeric: 'tabular-nums' }}>
                      ({count})
                    </span>
                  )}
                </div>
                <div style={{ marginTop: 4, fontSize: 'clamp(12px, 1.2vw, 18px)', fontWeight: 600, color: `${c.color}cc` }}>
                  {c.th} · {c.lo}
                </div>
              </div>
            )
          })}
        </div>

        {/* Queue area */}
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {COLUMNS.map((c, i) => (
            <QueueColumn
              key={c.status}
              orders={byStatus[c.status]}
              color={c.color}
              newIds={c.status === 'ready' ? newlyReadyIds : NO_IDS}
              last={i === COLUMNS.length - 1}
              loaded={loaded}
            />
          ))}
        </div>

        {/* Status bar */}
        <div style={{
          flexShrink: 0,
          borderTop: '1px solid rgba(255,255,255,0.08)',
          backgroundColor: '#080808',
          display: 'flex', alignItems: 'center', flexWrap: 'wrap',
          padding: 'clamp(8px, 1vw, 14px) 20px', gap: 'clamp(12px, 1.6vw, 24px)',
          fontSize: 'clamp(14px, 1.4vw, 28px)',
        }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: pollFailed ? RED : GREEN, boxShadow: `0 0 6px ${pollFailed ? RED : GREEN}`, display: 'inline-block', flexShrink: 0 }} />
          <span style={{ color: pollFailed ? RED : 'rgba(255,255,255,0.6)', letterSpacing: '2px', textTransform: 'uppercase', fontWeight: 700 }}>
            {pollFailed ? 'Offline' : 'Live'}
          </span>
          {pollFailed && (
            <span role="alert" style={{ color: RED }}>เชื่อมต่อไม่ได้ — แสดงข้อมูลล่าสุด</span>
          )}
          <span style={{ color: 'rgba(255,255,255,0.75)' }}>รับออเดอร์แล้ว {waiting.length} คิว</span>
          <span style={{ color: 'rgba(255,255,255,0.35)' }}>·</span>
          <span style={{ color: 'rgba(255,255,255,0.75)' }}>กำลังทำ {making.length} คิว</span>
          <span style={{ color: 'rgba(255,255,255,0.35)' }}>·</span>
          <span style={{ color: 'rgba(255,255,255,0.75)' }}>พร้อมแล้ว {ready.length} คิว</span>
        </div>
      </div>
    </div>
  )
}
