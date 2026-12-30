'use client'

import { useEffect, useRef, useState } from 'react'
import { PinInput } from './PinInput'
import { hashEmployeePin } from '@/lib/employee-pin'
import { logAccountEvent } from '@/lib/account-events'
import { MAIN } from '@/lib/site-colors'
import { parseHourlyRate, saveHourlyRate } from './EditEmployeeModal'
const OVERLAY: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 1000, backgroundColor: 'rgba(0,0,0,0.7)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
}
const CARD: React.CSSProperties = {
  backgroundColor: 'var(--site-card)', border: '1px solid var(--site-line)',
  borderRadius: 16, padding: 28, width: '100%', maxWidth: 460,
  maxHeight: '90vh', overflowY: 'auto',
  fontFamily: 'var(--font-body, Inter, sans-serif)',
}
const LABEL: React.CSSProperties = { color: 'var(--site-sec)', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 6 }
const INP: React.CSSProperties = { width: '100%', backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-ctl)', borderRadius: 8, padding: '11px 14px', color: 'var(--site-text)', fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit' }

const WEAK_PINS = new Set(['0000','1111','2222','3333','4444','5555','6666','7777','8888','9999','1234','4321','1230','0123'])

interface AddEmployeeModalProps {
  shopId: string
  roles: ('cashier' | 'manager')[]
  // only the owner sets the hourly rate (082)
  canSetRate: boolean
  // warning = the employee was added but something after it failed
  onSaved: (warning?: string) => void
  onClose: () => void
}

export function AddEmployeeModal({ shopId, roles, canSetRate, onSaved, onClose }: AddEmployeeModalProps) {
  const [name, setName]           = useState('')
  const [role, setRole]           = useState<'cashier' | 'manager'>('cashier')
  const [pin, setPin]             = useState('')
  const [pinVisible, setPinVisible] = useState(false)
  const [hourlyRate, setHourlyRate] = useState('')
  const [notes, setNotes]         = useState('')
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const [pinError, setPinError]   = useState('')
  const overlayRef                = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const validatePin = (p: string) => {
    if (p.length !== 4) return 'PIN ต้องมี 4 หลัก'
    if (WEAK_PINS.has(p)) return 'PIN นี้ง่ายเกินไป กรุณาเลือก PIN อื่น'
    return ''
  }

  const handleSave = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) { setError('กรุณาใส่ชื่อพนักงาน'); return }
    const pErr = validatePin(pin)
    if (pErr) { setPinError(pErr); return }
    const rate = canSetRate ? parseHourlyRate(hourlyRate) : null
    if (rate === 'invalid') { setError('ค่าจ้างต่อชั่วโมงต้องเป็นตัวเลข 0 ถึง 99,999,999.99'); return }

    setSaving(true); setError(''); setPinError('')
    try {
      const pinHash = await hashEmployeePin(pin)
      if (!pinHash) throw new Error('ไม่สามารถเข้ารหัส PIN ได้')

      const { authClient } = await import('@/lib/supabase-auth')
      const { data: added, error: insertErr } = await authClient.from('employees').insert({
        shop_id:     shopId,
        name:        trimmedName,
        role,
        pin_hash:    pinHash,
        notes:       notes.trim() || null,
      }).select('id').single()

      if (insertErr) {
        if (insertErr.message.includes('unique')) {
          setPinError('PIN นี้ถูกใช้แล้ว กรุณาเลือก PIN อื่น')
        } else {
          throw insertErr
        }
        return
      }

      await logAccountEvent('shop_settings_updated' as never, `Employee added: ${trimmedName}`)
      // saving again would add the employee twice, so a failed rate is reported on the list instead
      const rateErr = rate !== null ? await saveHourlyRate((added as { id: string }).id, rate) : null
      onSaved(rateErr ? `เพิ่ม ${trimmedName} แล้ว แต่บันทึกค่าจ้างไม่สำเร็จ: ${rateErr} (ตั้งค่าจ้างใหม่ที่ปุ่มแก้ไข)` : undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={overlayRef} style={OVERLAY} onClick={e => { if (e.target === overlayRef.current) onClose() }}>
      <div style={CARD}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--site-text)' }}>เพิ่มพนักงาน</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 20, cursor: 'pointer', lineHeight: 1, padding: 4 }}>×</button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Name */}
          <div>
            <label style={LABEL}>ชื่อ <span style={{ color: 'var(--site-bad)' }}>*</span></label>
            <input aria-label="ชื่อ" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="เช่น น้องแนน" style={INP} autoFocus />
          </div>

          {/* Role */}
          <div>
            <label style={{ ...LABEL, marginBottom: 10 }}>บทบาท</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {([['cashier', '👨‍🍳', 'พนักงาน', 'รับออเดอร์ / ชำระเงิน'], ['manager', '👨‍💼', 'ผู้จัดการ', 'จัดการเมนูและรายงาน']] as const).filter(([r]) => roles.includes(r)).map(([r, icon, label, sub]) => (
                <button key={r} onClick={() => setRole(r)} style={{
                  padding: '12px 14px', borderRadius: 10, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
                  backgroundColor: role === r ? 'color-mix(in srgb, var(--site-river) 8%, transparent)' : 'var(--site-raised)',
                  border: `2px solid ${role === r ? 'color-mix(in srgb, var(--site-river) 40%, transparent)' : 'var(--site-line)'}`,
                  transition: 'all 0.15s',
                }}>
                  <div style={{ fontSize: 18, marginBottom: 4 }}>{icon}</div>
                  <div style={{ color: 'var(--site-text)', fontSize: 13, fontWeight: 600 }}>{label}</div>
                  <div style={{ color: 'var(--site-sec)', fontSize: 11, marginTop: 2 }}>{sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* PIN */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <label style={{ ...LABEL, marginBottom: 0 }}>PIN 4 หลัก <span style={{ color: 'var(--site-bad)' }}>*</span></label>
              <button onClick={() => setPinVisible(v => !v)} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                {pinVisible ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            <PinInput value={pin} onChange={p => { setPin(p); setPinError('') }} visible={pinVisible} error={!!pinError} />
            {pinError && <div style={{ color: 'var(--site-bad)', fontSize: 12, marginTop: 6 }}>{pinError}</div>}
            <div style={{ color: 'var(--site-sec)', fontSize: 11, marginTop: 6 }}>พนักงานใช้ PIN นี้ทั้งเข้าหน้าขายและลงเวลา</div>
          </div>

          {canSetRate && (
            <div>
              <label style={LABEL}>ค่าจ้างต่อชั่วโมง (LAK) <span style={{ color: 'var(--site-sec)', fontWeight: 400 }}>(ไม่บังคับ)</span></label>
              <input aria-label="ค่าจ้างต่อชั่วโมง (LAK)" type="number" min="0" value={hourlyRate} onChange={e => setHourlyRate(e.target.value)} placeholder="25000" style={INP} />
            </div>
          )}

          {/* Notes */}
          <div>
            <label style={LABEL}>หมายเหตุ <span style={{ color: 'var(--site-sec)', fontWeight: 400 }}>(ไม่บังคับ)</span></label>
            <textarea aria-label="หมายเหตุ" value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="ข้อมูลเพิ่มเติม..." style={{ ...INP, resize: 'vertical', lineHeight: 1.6 }} />
          </div>

          {error && <div style={{ backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)', borderRadius: 8, padding: '10px 14px', color: 'var(--site-bad)', fontSize: 13 }}>{error}</div>}

          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <button onClick={onClose} style={{ flex: 1, padding: '12px 0', borderRadius: 9, border: '1px solid var(--site-line)', backgroundColor: 'var(--site-raised)', color: 'var(--site-sec)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
              ยกเลิก
            </button>
            <button onClick={handleSave} disabled={saving || !name.trim() || pin.length !== 4} style={{
              flex: 2, padding: '12px 0', borderRadius: 9, border: 'none', fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
              backgroundColor: (saving || !name.trim() || pin.length !== 4) ? 'color-mix(in srgb, var(--site-river) 30%, transparent)' : MAIN,
              color: (saving || !name.trim() || pin.length !== 4) ? 'var(--site-mute)' : '#fff',
              cursor: (saving || !name.trim() || pin.length !== 4) ? 'not-allowed' : 'pointer',
              transition: 'all 0.2s',
            }}>
              {saving ? 'กำลังบันทึก...' : 'เพิ่มพนักงาน'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
