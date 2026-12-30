'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { parseUserAgent } from '@/lib/user-agent-parser'
import { MAIN } from '@/lib/site-colors'
import { logAccountEvent } from '@/lib/account-events'
const CARD: React.CSSProperties = {
  backgroundColor: 'var(--site-raised)',
  border: '1px solid var(--site-line)',
  borderRadius: 16,
  padding: 24,
  marginBottom: 24,
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  const h = Math.floor(diff / 3600000)
  const d = Math.floor(diff / 86400000)
  if (m < 1) return 'เมื่อสักครู่'
  if (m < 60) return `${m} นาทีที่แล้ว`
  if (h < 24) return `${h} ชั่วโมงที่แล้ว`
  return `${d} วันที่แล้ว`
}

export function SessionsSection() {
  const { user } = useAuth()
  const router = useRouter()
  const [parsed, setParsed] = useState<{ browser: string; os: string; deviceType: string } | null>(null)
  const [lastSeen, setLastSeen] = useState<string | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState('')

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setParsed(parseUserAgent(navigator.userAgent))
    }
    if (user?.last_sign_in_at) setLastSeen(user.last_sign_in_at)
  }, [user])

  const handleRevokeAll = async () => {
    setRevoking(true)
    setRevokeError('')
    try {
      await logAccountEvent('sessions_revoked')
      const { authClient } = await import('@/lib/supabase-auth')
      const { error } = await authClient.auth.signOut({ scope: 'global' })
      if (error) throw error
      router.replace('/login')
    } catch (e) {
      console.error('[sessions] sign-out of all devices failed:', e)
      setRevokeError('ยังไม่ได้ออกจากทุกอุปกรณ์ ตรวจอินเทอร์เน็ตแล้วลองใหม่')
      setRevoking(false)
      setShowConfirm(false)
    }
  }

  const deviceIcon = parsed?.deviceType === 'mobile' ? '📱' : '💻'

  return (
    <>
      <div style={CARD}>
        <div style={{ marginBottom: 16 }}>
          <div style={{ color: 'var(--site-text)', fontSize: 15, fontWeight: 600, marginBottom: 4 }}>เซสชันที่ใช้งานอยู่</div>
          <div style={{ color: 'var(--site-sec)', fontSize: 13 }}>อุปกรณ์ที่ลงชื่อเข้าใช้บัญชีของคุณ</div>
        </div>

        {/* Current session row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-line)', borderRadius: 10 }}>
          <div style={{ fontSize: 24, flexShrink: 0 }}>{deviceIcon}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: 'var(--site-text)', fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              {parsed ? `${parsed.browser} บน ${parsed.os}` : 'อุปกรณ์ปัจจุบัน'}
            </div>
            <div style={{ color: 'var(--site-sec)', fontSize: 12 }}>
              {lastSeen ? `ใช้งานล่าสุด ${timeAgo(lastSeen)}` : 'กำลังใช้งาน'}
            </div>
          </div>
          <div style={{ flexShrink: 0, padding: '4px 10px', backgroundColor: 'color-mix(in srgb, var(--site-river) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--site-river) 25%, transparent)', borderRadius: 20, color: MAIN, fontSize: 11, fontWeight: 600 }}>
            เซสชันปัจจุบัน
          </div>
        </div>

        {/* Revoke button */}
        <div style={{ marginTop: 16 }}>
          <button
            onClick={() => setShowConfirm(true)}
            style={{
              padding: '9px 18px',
              backgroundColor: 'color-mix(in srgb, var(--site-bad) 6%, transparent)',
              border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)',
              borderRadius: 8, color: 'var(--site-bad)',
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
              fontFamily: 'inherit', transition: 'all 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--site-bad) 10%, transparent)')}
            onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--site-bad) 6%, transparent)')}
          >
            ออกจากระบบทุกอุปกรณ์
          </button>
          {revokeError && <div role="alert" style={{ color: 'var(--site-bad)', fontSize: 13, marginTop: 10 }}>{revokeError}</div>}
        </div>
      </div>

      {/* Confirmation modal */}
      {showConfirm && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
          <div style={{ backgroundColor: 'var(--site-card)', border: '1px solid var(--site-line)', borderRadius: 16, padding: '28px 28px', maxWidth: 380, width: '100%' }}>
            <div style={{ fontSize: 24, marginBottom: 12 }}>⚠️</div>
            <div style={{ color: 'var(--site-text)', fontWeight: 700, fontSize: 17, marginBottom: 8 }}>ออกจากระบบทุกอุปกรณ์?</div>
            <div style={{ color: 'var(--site-sec)', fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
              คุณจะถูกออกจากระบบจากทุกอุปกรณ์ รวมถึงอุปกรณ์นี้ด้วย
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setShowConfirm(false)}
                style={{ flex: 1, padding: '11px', backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-line)', borderRadius: 9, color: 'var(--site-sec)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                ยกเลิก
              </button>
              <button
                onClick={handleRevokeAll}
                disabled={revoking}
                style={{ flex: 1, padding: '11px', backgroundColor: revoking ? 'color-mix(in srgb, var(--site-bad) 30%, transparent)' : 'color-mix(in srgb, var(--site-bad) 85%, transparent)', border: 'none', borderRadius: 9, color: revoking ? 'var(--site-text)' : '#fff', fontSize: 14, fontWeight: 700, cursor: revoking ? 'wait' : 'pointer', fontFamily: 'inherit' }}
              >
                {revoking ? 'กำลังออก...' : 'ยืนยัน'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
