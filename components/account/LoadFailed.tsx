export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ textAlign: 'center', padding: '20px 0', color: 'var(--site-bad)', fontSize: 14 }}>
      โหลด{what}ไม่ได้ เช็กอินเทอร์เน็ตแล้วลองใหม่
      <div style={{ marginTop: 12 }}>
        <button onClick={onRetry} style={{ minHeight: 44, padding: '0 24px', borderRadius: 8, border: '1px solid var(--site-river)', background: 'none', color: 'var(--site-river)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>ลองใหม่</button>
      </div>
    </div>
  )
}
