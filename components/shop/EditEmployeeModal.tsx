'use client'

import { useEffect, useRef, useState } from 'react'
import { PinInput } from './PinInput'
import { hashEmployeePin } from '@/lib/employee-pin'
import { MAIN } from '@/lib/site-colors'
import { logAccountEvent } from '@/lib/account-events'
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

export interface EmployeeRow {
  id: string
  name: string
  role: 'cashier' | 'manager'
  is_active: boolean
  notes: string | null
}

// The hourly rate is pay: since 082 only the owner reads or sets it, through RPCs ('' = no rate)
export function parseHourlyRate(text: string): number | null | 'invalid' {
  if (!text.trim()) return null
  const n = Number(text)
  // same range as set_employee_hourly_rate (numeric(10,2))
  return Number.isFinite(n) && n >= 0 && n < 100000000 ? n : 'invalid'
}
// returns an error text, or null when saved
export async function saveHourlyRate(employeeId: string, rate: number | null): Promise<string | null> {
  const { authClient, isNetworkError } = await import('@/lib/supabase-auth')
  const { error } = await authClient.rpc('set_employee_hourly_rate', { p_employee_id: employeeId, p_hourly_rate: rate })
  if (!error) return null
  if (error.code === '42501') return 'ค่าจ้างตั้งได้เฉพาะเจ้าของร้าน (ถ้าเป็นเจ้าของ ให้ออกจากระบบแล้วเข้าใหม่)'
  if (error.code === '22023') return 'ค่าจ้างต่อชั่วโมงต้องอยู่ระหว่าง 0 ถึง 99,999,999.99'
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด'
  return error.message
}

const NO_RIGHT = 'บัญชีนี้ไม่มีสิทธิ์แก้พนักงานคนนี้ (เจ้าของร้านแก้ได้ทุกคน ผู้จัดการแก้ได้เฉพาะพนักงานขาย) — ไม่ได้บันทึก'

interface EditEmployeeModalProps {
  employee: EmployeeRow
  // null = this account does not set rates (manager), or the rates did not load
  hourlyRate: { value: number | null } | null
  roles: EmployeeRow['role'][]
  onSaved: () => void
  onClose: () => void
  initialTab?: 'info' | 'pin'
}

export function EditEmployeeModal({ employee, hourlyRate: rate, roles, onSaved, onClose, initialTab = 'info' }: EditEmployeeModalProps) {
  const [tab, setTab]             = useState<'info' | 'pin'>(initialTab)
  const [name, setName]           = useState(employee.name)
  const [role, setRole]           = useState<'cashier' | 'manager'>(employee.role)
  const [hourlyRate, setHourlyRate] = useState(rate?.value != null ? String(rate.value) : '')
  const [notes, setNotes]         = useState(employee.notes ?? '')
  const [pin, setPin]             = useState('')
  const [pinVisible, setPinVisible] = useState(false)
  const [pinError, setPinError]   = useState('')
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const overlayRef                = useRef<HTMLDivElement>(null)
  // name/role/notes were saved but the rate was not: closing must still refresh the list
  const infoSaved                 = useRef(false)
  const close = () => { if (infoSaved.current) onSaved(); else onClose() }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  const handleSaveInfo = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) { setError('กรุณาใส่ชื่อพนักงาน'); return }
    const newRate = parseHourlyRate(hourlyRate)
    if (newRate === 'invalid') { setError('ค่าจ้างต่อชั่วโมงต้องเป็นตัวเลข 0 ถึง 99,999,999.99'); return }
    setSaving(true); setError('')
    try {
      const { authClient } = await import('@/lib/supabase-auth')
      const { data: changed, error: err } = await authClient.from('employees').update({
        name:        trimmedName,
        role,
        notes:       notes.trim() || null,
      }).eq('id', employee.id).select('id')
      if (err) throw err
      if (!changed?.length) throw new Error(NO_RIGHT)
      // the info save above can be repeated safely, so on failure the modal stays open for a retry
      if (rate && newRate !== rate.value) {
        const rateErr = await saveHourlyRate(employee.id, newRate)
        if (rateErr) { infoSaved.current = true; throw new Error(`บันทึกข้อมูลแล้ว แต่บันทึกค่าจ้างไม่สำเร็จ: ${rateErr}`) }
      }
      await logAccountEvent('shop_settings_updated' as never, `Employee updated: ${trimmedName}`)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด')
    } finally {
      setSaving(false)
    }
  }

  const handleSavePin = async () => {
    if (pin.length !== 4) { setPinError('PIN ต้องมี 4 หลัก'); return }
    if (WEAK_PINS.has(pin)) { setPinError('PIN นี้ง่ายเกินไป กรุณาเลือก PIN อื่น'); return }
    setSaving(true); setPinError(''); setError('')
    try {
      const pinHash = await hashEmployeePin(pin)
      if (!pinHash) throw new Error('ไม่สามารถเข้ารหัส PIN ได้')
      const { authClient } = await import('@/lib/supabase-auth')
      const { data: changed, error: err } = await authClient.from('employees').update({ pin_hash: pinHash }).eq('id', employee.id).select('id')
      if (err) {
        if (err.message.includes('unique')) { setPinError('PIN นี้ถูกใช้แล้ว กรุณาเลือก PIN อื่น') }
        else throw err
        return
      }
      if (!changed?.length) throw new Error(NO_RIGHT)
      await logAccountEvent('shop_settings_updated' as never, `Employee PIN changed: ${employee.name}`)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={overlayRef} style={OVERLAY} onClick={e => { if (e.target === overlayRef.current) close() }}>
      <div style={CARD}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--site-text)' }}>แก้ไขพนักงาน</div>
          <button onClick={close} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 20, cursor: 'pointer', lineHeight: 1, padding: 4 }}>×</button>
        </div>

        {/* Tab bar */}
        <div style={{ display: 'flex', gap: 0, marginBottom: 24, borderBottom: '1px solid var(--site-line)' }}>
          {(['info', 'pin'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              padding: '8px 16px', background: 'none', border: 'none',
              borderBottom: `2px solid ${tab === t ? MAIN : 'transparent'}`,
              color: tab === t ? MAIN : 'var(--site-mute)',
              fontSize: 13, fontWeight: tab === t ? 600 : 400,
              cursor: 'pointer', fontFamily: 'inherit', marginBottom: -1,
              transition: 'color 0.15s',
            }}>
              {t === 'info' ? 'ข้อมูล' : 'เปลี่ยน PIN'}
            </button>
          ))}
        </div>

        {tab === 'info' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <label style={LABEL}>ชื่อ <span style={{ color: 'var(--site-bad)' }}>*</span></label>
              <input aria-label="ชื่อ" type="text" value={name} onChange={e => setName(e.target.value)} style={INP} autoFocus />
            </div>
            <div>
              <label style={{ ...LABEL, marginBottom: 10 }}>บทบาท</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {([['cashier', '👨‍🍳', 'พนักงาน'], ['manager', '👨‍💼', 'ผู้จัดการ']] as const).filter(([r]) => roles.includes(r)).map(([r, icon, label]) => (
                  <button key={r} onClick={() => setRole(r)} style={{
                    padding: '12px', borderRadius: 10, textAlign: 'center', cursor: 'pointer', fontFamily: 'inherit',
                    backgroundColor: role === r ? 'color-mix(in srgb, var(--site-river) 8%, transparent)' : 'var(--site-raised)',
                    border: `2px solid ${role === r ? 'color-mix(in srgb, var(--site-river) 40%, transparent)' : 'var(--site-line)'}`,
                    transition: 'all 0.15s',
                  }}>
                    <div style={{ fontSize: 18, marginBottom: 4 }}>{icon}</div>
                    <div style={{ color: 'var(--site-text)', fontSize: 13, fontWeight: 600 }}>{label}</div>
                  </button>
                ))}
              </div>
            </div>
            {rate && (
              <div>
                <label style={LABEL}>ค่าจ้างต่อชั่วโมง (LAK)</label>
                <input aria-label="ค่าจ้างต่อชั่วโมง (LAK)" type="number" min="0" value={hourlyRate} onChange={e => setHourlyRate(e.target.value)} placeholder="25000" style={INP} />
              </div>
            )}
            <div>
              <label style={LABEL}>หมายเหตุ</label>
              <textarea aria-label="หมายเหตุ" value={notes} onChange={e => setNotes(e.target.value)} rows={2} style={{ ...INP, resize: 'vertical', lineHeight: 1.6 }} />
            </div>
            {error && <div style={{ backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)', borderRadius: 8, padding: '10px 14px', color: 'var(--site-bad)', fontSize: 13 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={close} style={{ flex: 1, padding: '12px 0', borderRadius: 9, border: '1px solid var(--site-line)', backgroundColor: 'var(--site-raised)', color: 'var(--site-sec)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>ยกเลิก</button>
              <button onClick={handleSaveInfo} disabled={saving || !name.trim()} style={{ flex: 2, padding: '12px 0', borderRadius: 9, border: 'none', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', backgroundColor: (saving || !name.trim()) ? 'color-mix(in srgb, var(--site-river) 30%, transparent)' : MAIN, color: (saving || !name.trim()) ? 'var(--site-mute)' : '#fff', cursor: (saving || !name.trim()) ? 'not-allowed' : 'pointer' }}>
                {saving ? 'กำลังบันทึก...' : 'บันทึก'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ padding: '12px 14px', backgroundColor: 'var(--site-raised)', borderRadius: 8, border: '1px solid var(--site-line)', color: 'var(--site-sec)', fontSize: 13, lineHeight: 1.6 }}>
              PIN ปัจจุบันจะถูกยกเลิก PIN ใหม่จะมีผลทันที
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <label style={{ ...LABEL, marginBottom: 0 }}>PIN ใหม่ 4 หลัก</label>
                <button onClick={() => setPinVisible(v => !v)} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                  {pinVisible ? 'ซ่อน' : 'แสดง'}
                </button>
              </div>
              <PinInput value={pin} onChange={p => { setPin(p); setPinError('') }} visible={pinVisible} error={!!pinError} />
              {pinError && <div style={{ color: 'var(--site-bad)', fontSize: 12, marginTop: 6 }}>{pinError}</div>}
            </div>
            {error && <div style={{ backgroundColor: 'color-mix(in srgb, var(--site-bad) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--site-bad) 20%, transparent)', borderRadius: 8, padding: '10px 14px', color: 'var(--site-bad)', fontSize: 13 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={close} style={{ flex: 1, padding: '12px 0', borderRadius: 9, border: '1px solid var(--site-line)', backgroundColor: 'var(--site-raised)', color: 'var(--site-sec)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>ยกเลิก</button>
              <button onClick={handleSavePin} disabled={saving || pin.length !== 4} style={{ flex: 2, padding: '12px 0', borderRadius: 9, border: 'none', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', backgroundColor: (saving || pin.length !== 4) ? 'color-mix(in srgb, var(--site-river) 30%, transparent)' : MAIN, color: (saving || pin.length !== 4) ? 'var(--site-mute)' : '#fff', cursor: (saving || pin.length !== 4) ? 'not-allowed' : 'pointer' }}>
                {saving ? 'กำลังบันทึก...' : 'เปลี่ยน PIN'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
