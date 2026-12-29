'use client'

import { useEffect, useRef, useState } from 'react'

const GOLD = '#c9a84c'

type Particle = {
  id: number; x: number; delay: number; color: string
  duration: number; size: number; rotation: number; wide: boolean
}

const COLORS = ['#c9a84c', '#c9a84c', '#ffd700', '#4cba7f', '#a0c4ff', '#fff', '#c9a84c']

function mkParticles(n: number): Particle[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    delay: Math.random() * 1.4,
    color: COLORS[i % COLORS.length],
    duration: 2.5 + Math.random() * 2.5,
    size: 5 + Math.random() * 8,
    rotation: Math.random() * 360,
    wide: i % 3 === 0,
  }))
}

const CSS = `
@keyframes _os_tick   { from{stroke-dashoffset:120;opacity:0} to{stroke-dashoffset:0;opacity:1} }
@keyframes _os_ring   { 0%{transform:scale(0);opacity:0} 55%{transform:scale(1.1)} to{transform:scale(1);opacity:1} }
@keyframes _os_in     { from{opacity:0;transform:translateY(18px)} to{opacity:1;transform:none} }
@keyframes _os_fall   { 0%{transform:translateY(-20px) rotate(var(--r));opacity:1} to{transform:translateY(110vh) rotate(calc(var(--r) + 720deg));opacity:0} }
@keyframes _os_blink  { 0%,100%{opacity:0.9} 50%{opacity:0.3} }
@media (prefers-reduced-motion:reduce){
  [data-os]{animation:none!important;stroke-dashoffset:0!important;opacity:1!important}
}
`

export type PrintStatus = 'off' | 'printing' | 'sent' | 'error'

// checkout_order (072) sells even when the system stock is short and lists what was short
export type StockWarning = { inventory_id: string; name: string; unit: string; needed: number; had: number }

export interface OrderSuccessProps {
  queue: number
  total: number
  change?: number
  splitParts?: { cash: number; transfer: number }
  onDismiss: () => void
  printStatus?: PrintStatus
  printError?: string
  onRetryPrint?: () => void
  stockWarnings?: StockWarning[]
  waitsHere?: boolean // sold without internet: the bill is on this device only (new look)
}

// Counts down to the next bill, shared by both looks
export function useSuccessCountdown({ onDismiss, printStatus, stockWarnings, change }: { onDismiss: () => void; printStatus: PrintStatus; stockWarnings: StockWarning[]; change: number }) {
  const [count, setCount] = useState(3)
  // Hold the screen while printing, on a print error, on a stock warning and while change is counted out, so none is skipped unseen
  const paused = printStatus === 'printing' || printStatus === 'error' || stockWarnings.length > 0 || change > 0

  useEffect(() => {
    if (paused) return
    const t = setInterval(() => {
      setCount(n => {
        if (n <= 1) { clearInterval(t); onDismiss(); return 0 }
        return n - 1
      })
    }, 1000)
    return () => clearInterval(t)
  }, [onDismiss, paused])

  return { count, paused }
}

export function OrderSuccess({ queue, total, change = 0, splitParts, onDismiss, printStatus = 'off', printError, onRetryPrint, stockWarnings = [] }: OrderSuccessProps) {
  const particles = useRef(mkParticles(52)).current
  const { count, paused } = useSuccessCountdown({ onDismiss, printStatus, stockWarnings, change })

  return (
    <div
      role="alertdialog"
      aria-live="polite"
      aria-label="ออเดอร์สำเร็จ"
      style={{
        position: 'fixed', inset: 0, zIndex: 500,
        backgroundColor: '#0a0a0a',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <style>{CSS}</style>

      {/* confetti */}
      {particles.map(p => (
        <div
          key={p.id}
          aria-hidden="true"
          data-os="confetti"
          style={{
            position: 'absolute', top: 0,
            left: `${p.x}%`,
            width: p.wide ? p.size * 2.2 : p.size,
            height: p.wide ? p.size * 0.45 : p.size,
            backgroundColor: p.color,
            borderRadius: p.id % 4 === 0 ? '50%' : 2,
            animation: `_os_fall ${p.duration}s ${p.delay}s ease-in forwards`,
            ['--r' as string]: `${p.rotation}deg`,
            opacity: 0,
          }}
        />
      ))}

      {/* animated tick */}
      <div
        data-os="ring"
        style={{
          marginBottom: 36,
          animation: '_os_ring 0.65s cubic-bezier(0.175,0.885,0.32,1.275) forwards',
          opacity: 0,
        }}
      >
        <svg width={108} height={108} viewBox="0 0 108 108" aria-hidden="true">
          <circle cx={54} cy={54} r={50} fill="rgba(201,168,76,0.07)" stroke="rgba(201,168,76,0.18)" strokeWidth={2} />
          <polyline
            data-os="tick"
            points="32,54 47,69 76,37"
            fill="none"
            stroke={GOLD}
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={120}
            strokeDashoffset={120}
            style={{ animation: '_os_tick 0.5s 0.5s cubic-bezier(0.4,0,0.2,1) forwards' }}
          />
        </svg>
      </div>

      {/* text content */}
      <div
        data-os="text"
        style={{ textAlign: 'center', animation: '_os_in 0.5s 0.2s both' }}
      >
        <div style={{
          fontSize: 26, fontWeight: 900, color: '#fff',
          marginBottom: 16, fontFamily: 'var(--font-heading)',
          letterSpacing: '-0.5px',
        }}>
          ออเดอร์สำเร็จ!
        </div>
        <div style={{
          fontSize: 88, fontWeight: 900, color: GOLD, lineHeight: 1,
          fontFamily: 'var(--font-heading)', letterSpacing: '-3px',
          marginBottom: 16, fontVariantNumeric: 'tabular-nums',
        }}>
          #{String(queue).padStart(3, '0')}
        </div>
        <div style={{
          fontSize: 22, color: 'rgba(255,255,255,0.4)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {total.toLocaleString('en-US')} ₭
        </div>
        {splitParts && (
          <div style={{ marginTop: 8, fontSize: 16, color: 'rgba(255,255,255,0.6)', fontVariantNumeric: 'tabular-nums' }}>
            เงินสด {splitParts.cash.toLocaleString('en-US')} · โอน {splitParts.transfer.toLocaleString('en-US')}
          </div>
        )}
        {change > 0 && (
          <div style={{ marginTop: 10, fontSize: 30, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
            ทอน {change.toLocaleString('en-US')} ₭
          </div>
        )}
        {printStatus !== 'error' && (
          <div style={{ marginTop: 18, fontSize: 15, color: 'rgba(255,255,255,0.6)' }}>
            {printStatus === 'printing' ? '🖨 กำลังส่งพิมพ์ใบเสร็จ...'
              : printStatus === 'sent' ? '🖨 ส่งพิมพ์แล้ว — ถ้าไม่มีกระดาษออก กดพิมพ์ซ้ำที่ "คิว & ออเดอร์"'
              : 'พิมพ์อัตโนมัติปิดอยู่ — พิมพ์ใบเสร็จได้ที่ "คิว & ออเดอร์"'}
          </div>
        )}
      </div>

      {stockWarnings.length > 0 && (
        <div role="status" style={{
          marginTop: 24, maxWidth: 440, maxHeight: 180, overflowY: 'auto', padding: '12px 18px', borderRadius: 12,
          backgroundColor: 'rgba(240,180,60,0.1)', border: '1px solid rgba(240,180,60,0.5)',
        }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#f0b43c', marginBottom: 6 }}>ขายแล้ว แต่สต็อกในระบบไม่พอ — แจ้งผู้จัดการเช็คสต็อก</div>
          {stockWarnings.map(w => (
            <div key={w.inventory_id} style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', fontVariantNumeric: 'tabular-nums' }}>
              {w.name}: ใช้ {Number(w.needed).toLocaleString('en-US')} {w.unit} · ในระบบเหลือ {Number(w.had).toLocaleString('en-US')} {w.unit}
            </div>
          ))}
        </div>
      )}

      {printStatus === 'error' && (
        <div role="alert" style={{
          marginTop: 28, maxWidth: 440, padding: '16px 20px', borderRadius: 14, textAlign: 'center',
          backgroundColor: 'rgba(255,107,107,0.12)', border: '2px solid rgba(255,107,107,0.6)',
        }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: '#ff6b6b', marginBottom: 6 }}>พิมพ์ใบเสร็จไม่สำเร็จ</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)', marginBottom: 14, overflowWrap: 'anywhere' }}>{printError}</div>
          {onRetryPrint && (
            <button onClick={onRetryPrint} style={{
              padding: '12px 28px', borderRadius: 12, border: 'none', cursor: 'pointer',
              backgroundColor: '#ff6b6b', color: '#0a0a0a', fontSize: 16, fontWeight: 800, fontFamily: 'var(--font-heading)',
            }}>🖨 พิมพ์อีกครั้ง</button>
          )}
        </div>
      )}

      {/* actions */}
      <div
        data-os="actions"
        style={{
          marginTop: 52,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', gap: 16,
          animation: '_os_in 0.5s 0.5s both',
        }}
      >
        {!paused && (
          <div style={{
            fontSize: 13, color: 'rgba(255,255,255,0.25)',
            animation: '_os_blink 1.2s ease-in-out infinite',
          }}>
            อัตโนมัติกลับใน {count} วินาที...
          </div>
        )}
        <button
          onClick={onDismiss}
          disabled={printStatus === 'printing'}
          aria-label="ทำออเดอร์ใหม่"
          style={{
            opacity: printStatus === 'printing' ? 0.4 : 1,
            padding: '15px 40px', borderRadius: 14,
            border: `1px solid rgba(201,168,76,0.3)`,
            backgroundColor: 'rgba(201,168,76,0.1)',
            color: GOLD, fontSize: 16, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'var(--font-heading)',
            letterSpacing: '0.5px', transition: 'all 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(201,168,76,0.2)'; e.currentTarget.style.borderColor = 'rgba(201,168,76,0.5)' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(201,168,76,0.1)'; e.currentTarget.style.borderColor = 'rgba(201,168,76,0.3)' }}
        >
          ทำออเดอร์ใหม่ →
        </button>
      </div>
    </div>
  )
}
