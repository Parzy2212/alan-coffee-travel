'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { CTL, MAIN } from '@/lib/site-colors'
import { logAccountEvent } from '@/lib/account-events'
const CARD: React.CSSProperties = {
  backgroundColor: 'var(--site-raised)',
  border: '1px solid var(--site-line)',
  borderRadius: 16,
  padding: 24,
  marginBottom: 24,
}
const INP: React.CSSProperties = {
  width: '100%',
  backgroundColor: 'var(--site-raised)',
  border: '1px solid var(--site-ctl)',
  borderRadius: 8,
  padding: '12px 44px 12px 14px',
  color: 'var(--site-text)',
  fontSize: 14,
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  transition: 'border-color 0.15s',
}

type Strength = 'weak' | 'medium' | 'strong'

function getStrength(pw: string): Strength {
  if (pw.length < 8) return 'weak'
  const hasLetter = /[a-zA-Z]/.test(pw)
  const hasNumber = /[0-9]/.test(pw)
  const hasSymbol = /[^a-zA-Z0-9]/.test(pw)
  if (pw.length >= 12 && hasLetter && hasNumber && hasSymbol) return 'strong'
  if (hasLetter && hasNumber) return 'medium'
  return 'weak'
}

const STRENGTH = {
  weak:   { bars: 1, color: 'var(--site-bad)', label: 'ไม่ปลอดภัย' },
  medium: { bars: 2, color: 'var(--site-warn)', label: 'พอใช้'       },
  strong: { bars: 3, color: 'var(--site-ok)', label: 'แข็งแกร่ง'  },
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function PasswordSection() {
  const { user } = useAuth()
  const [expanded, setExpanded] = useState(false)
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [showCf, setShowCf] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [lastChanged, setLastChanged] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    async function load() {
      const { authClient } = await import('@/lib/supabase-auth')
      const { data } = await authClient
        .from('account_events')
        .select('created_at')
        .eq('user_id', user!.id)
        .in('event_type', ['password_changed', 'password_reset'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (data) setLastChanged(data.created_at)
    }
    load()
  }, [user])

  const strength = pw ? getStrength(pw) : null
  const mismatch = confirm.length > 0 && confirm !== pw
  const canSubmit = pw.length >= 8 && pw === confirm && !saving

  const handleSave = async () => {
    if (!canSubmit) return
    setSaving(true)
    setError('')
    try {
      const { authClient } = await import('@/lib/supabase-auth')
      const { error: updateError } = await authClient.auth.updateUser({ password: pw })
      if (updateError) { setError(updateError.message); return }
      await logAccountEvent('password_changed')
      setLastChanged(new Date().toISOString())
      setSaved(true)
      setPw(''); setConfirm('')
      setExpanded(false)
      setTimeout(() => setSaved(false), 3000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด กรุณาลองใหม่')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={CARD}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ color: 'var(--site-text)', fontSize: 15, fontWeight: 600, marginBottom: 4 }}>รหัสผ่าน</div>
          <div style={{ color: 'var(--site-sec)', fontSize: 13 }}>
            {saved
              ? <span style={{ color: 'var(--site-ok)' }}>เปลี่ยนรหัสผ่านสำเร็จ ✓</span>
              : lastChanged
              ? `อัปเดตล่าสุด: ${formatDate(lastChanged)}`
              : 'อัปเดตล่าสุด: ไม่ทราบ'}
          </div>
        </div>
        <button
          onClick={() => { setExpanded(v => !v); setError(''); setPw(''); setConfirm('') }}
          style={{
            padding: '9px 18px',
            backgroundColor: 'var(--site-raised)',
            border: '1px solid var(--site-line)',
            borderRadius: 8, color: 'var(--site-sec)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer',
            fontFamily: 'inherit', transition: 'all 0.15s',
          }}
          onMouseEnter={e => (e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--site-river) 30%, transparent)')}
          onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--site-line)')}
        >
          {expanded ? 'ยกเลิก' : 'เปลี่ยนรหัสผ่าน →'}
        </button>
      </div>

      {expanded && (
        <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid var(--site-line)', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* New password */}
          <div>
            <label style={{ color: 'var(--site-sec)', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 6 }}>
              รหัสผ่านใหม่
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPw ? 'text' : 'password'}
                aria-label="รหัสผ่านใหม่"
                placeholder="อย่างน้อย 8 ตัวอักษร"
                value={pw}
                onChange={e => setPw(e.target.value)}
                autoFocus
                autoComplete="new-password"
                style={INP}
              />
              <button
                type="button"
                onClick={() => setShowPw(v => !v)}
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--site-sec)', fontSize: 12, fontFamily: 'inherit', padding: '2px 4px' }}
              >
                {showPw ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            {pw.length > 0 && strength && (
              <div style={{ marginTop: 7 }}>
                <div style={{ display: 'flex', gap: 3, marginBottom: 3 }}>
                  {[1, 2, 3].map(bar => (
                    <div key={bar} style={{ flex: 1, height: 3, borderRadius: 99, backgroundColor: bar <= STRENGTH[strength].bars ? STRENGTH[strength].color : CTL, transition: 'background-color 0.2s' }} />
                  ))}
                </div>
                <div style={{ fontSize: 11, color: STRENGTH[strength].color }}>
                  {STRENGTH[strength].label}
                  {strength === 'weak' && <span style={{ color: 'var(--site-sec)', marginLeft: 6 }}>— ต้องอย่างน้อย 8 ตัวอักษร</span>}
                </div>
              </div>
            )}
          </div>

          {/* Confirm password */}
          <div>
            <label style={{ color: 'var(--site-sec)', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 6 }}>
              ยืนยันรหัสผ่านใหม่
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type={showCf ? 'text' : 'password'}
                aria-label="ยืนยันรหัสผ่านใหม่"
                placeholder="ใส่รหัสผ่านอีกครั้ง"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                autoComplete="new-password"
                style={{ ...INP, borderColor: mismatch ? 'color-mix(in srgb, var(--site-bad) 50%, transparent)' : 'var(--site-ctl)' }}
              />
              <button
                type="button"
                onClick={() => setShowCf(v => !v)}
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--site-sec)', fontSize: 12, fontFamily: 'inherit', padding: '2px 4px' }}
              >
                {showCf ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            {mismatch && <div style={{ color: 'var(--site-bad)', fontSize: 12, marginTop: 4 }}>รหัสผ่านไม่ตรงกัน</div>}
          </div>

          {error && (
            <div style={{ backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)', borderRadius: 8, padding: '10px 14px', color: 'var(--site-bad)', fontSize: 13 }}>
              {error}
            </div>
          )}

          <button
            onClick={handleSave}
            disabled={!canSubmit}
            style={{
              alignSelf: 'flex-start', padding: '11px 24px',
              backgroundColor: canSubmit ? MAIN : 'color-mix(in srgb, var(--site-river) 25%, transparent)',
              color: canSubmit ? '#fff' : 'var(--site-mute)',
              border: 'none', borderRadius: 9, fontSize: 14, fontWeight: 700,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit', transition: 'background-color 0.15s',
            }}
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
          </button>
        </div>
      )}
    </div>
  )
}
