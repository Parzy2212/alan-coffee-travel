import { BAD, LINE, MAIN, OK, tint } from '@/lib/site-colors'
import { useEffect, useState } from 'react'

function initials(n: string) { return n.split(' ').map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase() }

export function Avatar({ name, url, size = 56 }: { name: string; url: string | null; size?: number }) {
  const [err, setErr] = useState(false)
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', flexShrink: 0,
      backgroundColor: tint(MAIN, 13), border: `2px solid ${LINE}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {url && !err
        ? <img src={url} alt={name} style={{ width: size, height: size, objectFit: 'cover' }} onError={() => setErr(true)} />
        : <span style={{ fontSize: size * 0.35, fontWeight: 700, color: MAIN }}>{initials(name)}</span>}
    </div>
  )
}

export function Spinner() {
  return <><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style><span style={{ display: 'inline-block', width: 16, height: 16, border: `2px solid ${MAIN}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin .8s linear infinite', flexShrink: 0 }} /></>
}

/** Whole seconds left until `until` (ms since 1970). */
export function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  return Math.max(0, Math.ceil((until - now) / 1000))
}

export const goldButton = { padding: '14px 20px', borderRadius: 10, border: 'none', backgroundColor: MAIN, color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer' } as const
export const lineButton = { padding: '11px 20px', borderRadius: 10, border: `1px solid ${tint(MAIN, 35)}`, backgroundColor: tint(MAIN, 8), color: MAIN, fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const

export function ResultIcon({ ok }: { ok: boolean }) {
  const color = ok ? OK : BAD
  return (
    <div aria-hidden style={{ width: 76, height: 76, borderRadius: '50%', margin: '0 auto 20px', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 36, fontWeight: 700, color, border: `2px solid ${color}`, backgroundColor: tint(color, 13) }}>{ok ? '✓' : '!'}</div>
  )
}

export function ReasonBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" style={{ marginTop: 18, padding: '14px 16px', borderRadius: 10, backgroundColor: tint(BAD, 7), border: `1px solid ${tint(BAD, 25)}`,
      color: 'var(--site-bad)', fontSize: 15, lineHeight: 1.6, textAlign: 'left' }}>{children}</div>
  )
}
