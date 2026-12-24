import { useMemo, type CSSProperties } from 'react'
import { qrMatrix } from '@/lib/qr'

/** Drawn on this device: works without internet, and what it holds is not sent to another website. */
export function QrImage({ text, label, style }: { text: string; label: string; style?: CSSProperties }) {
  const { path, size } = useMemo(() => {
    const m = qrMatrix(text)
    return { size: m.length, path: m.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('') }
  }, [text])
  // 4 white modules around the code, as scanners expect
  return (
    <svg role="img" aria-label={label} viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges"
      style={{ display: 'block', width: '100%', height: 'auto', backgroundColor: '#fff', borderRadius: 14, ...style }}>
      <path d={path} fill="#000" />
    </svg>
  )
}
