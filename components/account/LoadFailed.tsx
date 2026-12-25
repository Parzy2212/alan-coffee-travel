export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ textAlign: 'center', padding: '20px 0', color: '#ff8080', fontSize: 14 }}>
      โหลด{what}ไม่ได้ เช็กอินเทอร์เน็ตแล้วลองใหม่
      <div style={{ marginTop: 12 }}>
        <button onClick={onRetry} style={{ minHeight: 44, padding: '0 24px', borderRadius: 8, border: '1px solid #c9a84c', background: 'none', color: '#c9a84c', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>ลองใหม่</button>
      </div>
    </div>
  )
}
