'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { markSaved } from '@/lib/unsaved'
import { getInitials } from '@/lib/avatar'
import { MAIN } from '@/lib/site-colors'
import { logAccountEvent } from '@/lib/account-events'
const CARD: React.CSSProperties = {
  backgroundColor: 'var(--site-raised)',
  border: '1px solid var(--site-line)',
  borderRadius: 16,
  padding: 24,
  marginBottom: 24,
}
const LABEL: React.CSSProperties = {
  color: 'var(--site-sec)',
  fontSize: 12,
  fontWeight: 600,
  
  display: 'block',
  marginBottom: 6,
}
const INP: React.CSSProperties = {
  width: '100%',
  backgroundColor: 'var(--site-raised)',
  border: '1px solid var(--site-ctl)',
  borderRadius: 8,
  padding: '12px 14px',
  color: 'var(--site-text)',
  fontSize: 14,
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  transition: 'border-color 0.15s',
}

interface Form {
  displayName: string
  phone: string
  language: string
  timezone: string
}

export function ProfileSection() {
  const { user } = useAuth()
  const [loadingProfile, setLoadingProfile] = useState(true)
  const [form, setForm] = useState<Form>({ displayName: '', phone: '', language: 'th', timezone: 'Asia/Vientiane' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!user) return
    async function load() {
      const { authClient } = await import('@/lib/supabase-auth')
      const { data } = await authClient
        .from('shop_users')
        .select('display_name, phone, language, timezone, full_name')
        .eq('user_id', user!.id)
        .maybeSingle()
      if (data) {
        setForm({
          displayName: data.display_name || data.full_name || '',
          phone: data.phone || '',
          language: data.language || 'th',
          timezone: data.timezone || 'Asia/Vientiane',
        })
      }
      setLoadingProfile(false)
    }
    load()
  }, [user])

  const handleSave = async () => {
    if (!user || saving) return
    setSaving(true)
    setSaveError(null)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    try {
      const { authClient } = await import('@/lib/supabase-auth')
      const { error } = await authClient
        .from('shop_users')
        .update({
          display_name: form.displayName.trim() || null,
          phone: form.phone.trim() || null,
          language: form.language,
          timezone: form.timezone,
        })
        .eq('user_id', user.id)
      if (error) throw error
      await logAccountEvent('profile_updated')
      markSaved()
      setSaved(true)
      savedTimer.current = setTimeout(() => setSaved(false), 2500)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด กรุณาลองใหม่')
    } finally {
      setSaving(false)
    }
  }

  const initials = getInitials(form.displayName, user?.email ?? '')
  const email = user?.email ?? ''

  return (
    <div>
      <p style={{ color: 'var(--site-sec)', fontSize: 14, marginBottom: 16 }}>ข้อมูลส่วนตัวและการตั้งค่าบัญชี</p>

      {/* Avatar */}
      <div style={CARD}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-sec)', marginBottom: 16 }}>รูปโปรไฟล์</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{
            width: 80, height: 80, borderRadius: '50%',
            backgroundColor: 'color-mix(in srgb, var(--site-river) 15%, transparent)',
            border: '2px solid color-mix(in srgb, var(--site-river) 35%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <span style={{ color: MAIN, fontSize: 28, fontWeight: 700, lineHeight: 1 }}>{initials}</span>
          </div>
        </div>
      </div>

      {/* Personal info */}
      <div style={CARD}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-sec)', marginBottom: 20 }}>ข้อมูลส่วนตัว</div>

        {loadingProfile ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {[1, 2, 3, 4].map(i => (
              <div key={i} style={{ height: 44, borderRadius: 8, backgroundColor: 'var(--site-raised)', animation: 'pulse 1.5s ease-in-out infinite' }} />
            ))}
            <style>{`@keyframes pulse { 0%,100%{opacity:.4} 50%{opacity:.7} }`}</style>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Display name */}
            <div>
              <label style={LABEL}>ชื่อแสดงผล</label>
              <input
                type="text"
                aria-label="ชื่อแสดงผล"
                placeholder="ใส่ชื่อที่ต้องการแสดง"
                value={form.displayName}
                onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))}
                style={INP}
              />
              <div style={{ color: 'var(--site-sec)', fontSize: 12, marginTop: 5 }}>
                ชื่อนี้แสดงในรายชื่อทีมงาน (ไม่ได้พิมพ์ลงใบเสร็จ — ชื่อบนใบเสร็จตั้งที่ ตั้งค่าร้าน)
              </div>
            </div>

            {/* Phone */}
            <div>
              <label style={LABEL}>
                เบอร์โทรศัพท์ <span style={{ color: 'var(--site-sec)', fontWeight: 400 }}>(ไม่บังคับ)</span>
              </label>
              <input
                type="tel"
                aria-label="เบอร์โทรศัพท์"
                placeholder="020-xxx-xxxx"
                value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                style={INP}
              />
            </div>

            {/* Error */}
            {saveError && (
              <div style={{ backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)', borderRadius: 8, padding: '10px 14px', color: 'var(--site-bad)', fontSize: 13 }}>
                {saveError}
              </div>
            )}

            {/* Save button */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 4 }}>
              <button
                onClick={handleSave}
                disabled={saving}
                style={{
                  padding: '11px 24px',
                  backgroundColor: saved ? 'color-mix(in srgb, var(--site-ok) 10%, transparent)' : saving ? 'color-mix(in srgb, var(--site-river) 35%, transparent)' : MAIN,
                  color: saved ? 'var(--site-ok)' : saving ? 'var(--site-mute)' : '#fff',
                  border: saved ? '1px solid color-mix(in srgb, var(--site-ok) 30%, transparent)' : 'none',
                  borderRadius: 9, fontSize: 14, fontWeight: 700,
                  cursor: saving ? 'wait' : 'pointer',
                  fontFamily: 'inherit', transition: 'all 0.2s',
                }}
              >
                {saving ? 'กำลังบันทึก...' : saved ? 'บันทึกแล้ว ✓' : 'บันทึกการเปลี่ยนแปลง'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Email (read-only) */}
      <div style={CARD}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-sec)', marginBottom: 16 }}>อีเมล</div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ color: 'var(--site-sec)', fontSize: 12, marginBottom: 4 }}>อีเมลปัจจุบัน</div>
            <div style={{ color: 'var(--site-text)', fontSize: 15, fontWeight: 500 }}>{email}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
