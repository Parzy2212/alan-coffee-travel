import Link from 'next/link'

const GOLD = '#c9a84c'

// Receipts, reports and settings are still one set for our own shop, so another shop cannot use the system yet.
export function ShopsClosed() {
  return (
    <main style={{ minHeight: '100vh', backgroundColor: '#0a0a0a', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, fontFamily: 'var(--font-body)' }}>
      <div style={{ width: '100%', maxWidth: 440, backgroundColor: '#111', border: '1px solid rgba(201,168,76,0.15)', borderRadius: 20, padding: '40px 28px', textAlign: 'center' }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 12 }}>ยังไม่เปิดรับร้านใหม่</h1>
        <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 1.7, marginBottom: 28 }}>
          พนักงานที่มีบัญชีแล้ว เข้าสู่ระบบได้เลย ถ้ายังไม่มีบัญชี ให้ขอลิงก์คำเชิญจากเจ้าของร้าน
        </p>
        <Link href="/login" style={{ display: 'block', padding: 14, borderRadius: 10, backgroundColor: GOLD, color: '#000', fontSize: 15, fontWeight: 700, textDecoration: 'none' }}>เข้าสู่ระบบ</Link>
        <Link href="/" style={{ display: 'block', padding: 14, marginTop: 8, color: 'rgba(255,255,255,0.7)', fontSize: 14, textDecoration: 'none' }}>กลับหน้าหลัก</Link>
      </div>
    </main>
  )
}
