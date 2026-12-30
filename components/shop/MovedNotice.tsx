import { MAIN, tint } from '@/lib/site-colors'


export function MovedNotice({ title, reason, links }: {
  title: string
  reason: string
  links: { href: string; label: string }[]
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--site-text)' }}>{title}</div>
      <div style={{ fontSize: 14, color: 'var(--site-sec)', lineHeight: 1.7, maxWidth: 520 }}>{reason}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {links.map(l => (
          <a key={l.href} href={l.href} style={{
            padding: '10px 18px', borderRadius: 10, border: `1px solid ${tint(MAIN, 33)}`,
            backgroundColor: tint(MAIN, 8), color: MAIN, fontSize: 14, fontWeight: 600, textDecoration: 'none',
          }}>{l.label} →</a>
        ))}
      </div>
    </div>
  )
}
