import { useEffect, useState } from 'react'

export const GOLD   = '#c9a84c'
export const BLACK  = '#0a0a0a'
export const CARD   = '#161616'
export const BORDER = 'rgba(201,168,76,0.18)'
export const GREEN  = '#4cba7f'
export const RED    = '#ff4d4d'
export const ORANGE = '#ff9933'

function initials(n: string) { return n.split(' ').map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase() }

export function Avatar({ name, url, size = 56 }: { name: string; url: string | null; size?: number }) {
  const [err, setErr] = useState(false)
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', flexShrink: 0,
      backgroundColor: `${GOLD}22`, border: `2px solid ${BORDER}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {url && !err
        ? <img src={url} alt={name} style={{ width: size, height: size, objectFit: 'cover' }} onError={() => setErr(true)} />
        : <span style={{ fontSize: size * 0.35, fontWeight: 700, color: GOLD }}>{initials(name)}</span>}
    </div>
  )
}

export function Spinner() {
  return <><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style><span style={{ display: 'inline-block', width: 16, height: 16, border: `2px solid ${GOLD}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin .8s linear infinite', flexShrink: 0 }} /></>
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

export const goldButton = { padding: '14px 20px', borderRadius: 10, border: 'none', backgroundColor: GOLD, color: '#0f0f0f', fontSize: 15, fontWeight: 700, cursor: 'pointer' } as const
export const lineButton = { padding: '11px 20px', borderRadius: 10, border: `1px solid ${GOLD}59`, backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const

export function ResultIcon({ ok }: { ok: boolean }) {
  const color = ok ? GREEN : RED
  return (
    <div aria-hidden style={{ width: 76, height: 76, borderRadius: '50%', margin: '0 auto 20px', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 36, fontWeight: 700, color, border: `2px solid ${color}`, backgroundColor: `${color}20` }}>{ok ? '✓' : '!'}</div>
  )
}

export function ReasonBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" style={{ marginTop: 18, padding: '14px 16px', borderRadius: 10, backgroundColor: `${RED}12`, border: `1px solid ${RED}40`,
      color: '#ffb3b3', fontSize: 15, lineHeight: 1.6, textAlign: 'left' }}>{children}</div>
  )
}
