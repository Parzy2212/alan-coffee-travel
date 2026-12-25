'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShopLayout } from '@/components/ShopLayout'
import { useShop } from '@/lib/use-shop'
import { useAuth } from '@/contexts/AuthContext'
import { EmployeeCard } from '@/components/shop/EmployeeCard'
import { AddEmployeeModal } from '@/components/shop/AddEmployeeModal'
import { EditEmployeeModal, type EmployeeRow } from '@/components/shop/EditEmployeeModal'
import { stillOpenTooLong } from '@/lib/shift-hours'
import { useSoloMode } from '@/lib/solo-mode'
import { EmployeeHistoryModal } from '@/components/shop/EmployeeHistoryModal'

const GOLD = '#c9a84c'

type ActiveShift = { id: string; employee_id: string; clocked_in: string }

type ModalState =
  | { type: 'add' }
  | { type: 'edit'; employee: EmployeeRow; tab: 'info' | 'pin' }
  | { type: 'history'; employee: EmployeeRow }
  | null

export default function EmployeesPage() {
  const { user } = useAuth()
  const { shopId, role: myRole, loading: shopLoading, error: shopError } = useShop(true)
  // managers handle cashier employees only (migration 080); the database refuses the rest
  const roles: EmployeeRow['role'][] = myRole === 'owner' ? ['cashier', 'manager'] : ['cashier']
  const { solo } = useSoloMode()
  const [employees, setEmployees] = useState<EmployeeRow[]>([])
  // employee id -> hourly rate; null = not loaded (managers never load it: pay is owner-only since 082)
  const [rates, setRates] = useState<Map<string, number | null> | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [listFailed, setListFailed] = useState(false)
  const [activeShifts, setActiveShifts] = useState<ActiveShift[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<ModalState>(null)
  const [pageErr, setPageErr] = useState('')

  const load = useCallback(async () => {
    if (!shopId) return
    const { authClient, dbErrorText } = await import('@/lib/supabase-auth')
    const [empRes, shiftRes, rateRes] = await Promise.all([
      authClient.from('employees').select('id, name, role, is_active, notes').eq('shop_id', shopId).order('name'),
      authClient.from('employee_shifts').select('id, employee_id, clocked_in').eq('shop_id', shopId).is('clocked_out', null),
      myRole === 'owner' ? authClient.rpc('get_employee_hourly_rates', { p_shop_id: shopId }) : null,
    ])
    const errs = [
      empRes.error && `โหลดรายชื่อพนักงานไม่ได้: ${dbErrorText(empRes.error)}`,
      shiftRes.error && `โหลดกะที่กำลังทำงานไม่ได้: ${dbErrorText(shiftRes.error)}`,
      rateRes?.error && `โหลดค่าจ้างไม่ได้ (ช่องค่าจ้างถูกซ่อนไว้จนกว่าจะโหลดได้): ${dbErrorText(rateRes.error)}`,
    ].filter(Boolean)
    setLoadErr(errs.join(' · '))
    setListFailed(!!empRes.error)
    setEmployees((empRes.data as EmployeeRow[]) ?? [])
    setActiveShifts((shiftRes.data as ActiveShift[]) ?? [])
    setRates(rateRes && !rateRes.error
      ? new Map(((rateRes.data ?? []) as { employee_id: string; hourly_rate: number | null }[]).map(r => [r.employee_id, r.hourly_rate]))
      : null)
    setLoading(false)
  }, [shopId, myRole])

  useEffect(() => {
    if (shopLoading) return
    if (shopId) load()
    else setLoading(false)
  }, [shopLoading, shopId, load])

  const activeShiftMap = new Map(activeShifts.map(s => [s.employee_id, s]))

  // Same rules the old HR on/off button had: never switch off someone who is still
  // clocked in at the kiosk, and take them off the future schedule.
  const handleToggleActive = async (emp: EmployeeRow) => {
    setPageErr('')
    const { authClient } = await import('@/lib/supabase-auth')
    let staffId: string | null = null
    if (emp.is_active) {
      const { data: hr, error: hrErr } = await authClient.from('staff').select('id').eq('employee_id', emp.id).maybeSingle()
      if (hrErr) { setPageErr(`ปิดใช้งานไม่ได้: ตรวจการลงเวลาไม่สำเร็จ (${hrErr.message})`); return }
      staffId = (hr as { id: string } | null)?.id ?? null
      if (staffId) {
        const { data: today, error: todayErr } = await authClient.rpc('get_staff_today_status')
        if (todayErr) { setPageErr(`ปิดใช้งานไม่ได้: ตรวจการลงเวลาไม่สำเร็จ (${todayErr.message})`); return }
        const t = ((today ?? []) as { id: string; clock_in: string | null; clock_out: string | null }[]).find(r => r.id === staffId)
        if (t?.clock_in && !t.clock_out) { setPageErr(`ปิดใช้งาน ${emp.name} ไม่ได้: ยังลงเวลาเข้างานอยู่ ให้ลงเวลาออกก่อน`); return }
      }
    }
    // RLS refuses by updating 0 rows without an error, so ask for the row back
    const { data: changed, error } = await authClient.from('employees').update({ is_active: !emp.is_active }).eq('id', emp.id).select('id')
    if (error || !changed?.length) { setPageErr(`เปลี่ยนสถานะไม่สำเร็จ: ${error?.message ?? 'ไม่มีสิทธิ์ หรือหมดเวลาเข้าสู่ระบบ ให้เข้าสู่ระบบใหม่'}`); return }
    if (staffId) {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
      // row security refuses by deleting 0 rows without an error, so compare with what was there
      const { data: future, error: readErr } = await authClient.from('staff_schedules').select('id')
        .eq('staff_id', staffId).gte('date', today)
      if (readErr) setPageErr(`ปิดใช้งานแล้ว แต่อ่านกะล่วงหน้าในตารางงานไม่ได้ จึงยังไม่ได้ลบ: ${readErr.message}`)
      else if (future?.length) {
        const { data: gone, error: schedErr } = await authClient.from('staff_schedules').delete()
          .eq('staff_id', staffId).gte('date', today).select('id')
        if (schedErr) setPageErr(`ปิดใช้งานแล้ว แต่ลบกะล่วงหน้าในตารางงานไม่สำเร็จ: ${schedErr.message}`)
        else if ((gone?.length ?? 0) < future.length) setPageErr(`ปิดใช้งานแล้ว แต่ลบกะล่วงหน้าได้ ${gone?.length ?? 0} จาก ${future.length} กะ (บัญชีนี้ไม่มีสิทธิ์ลบกะที่เหลือ ให้เจ้าของร้านลบในตารางงาน)`)
      }
    }
    load()
  }

  const totalActive = employees.filter(e => e.is_active).length
  const totalWorking = employees.filter(e => {
    const shift = activeShiftMap.get(e.id)
    return e.is_active && shift && !stillOpenTooLong(shift.clocked_in)
  }).length

  if (shopLoading || loading) {
    return (
      <ShopLayout>
        <div style={{ marginBottom: 32 }}>
          <div style={{ height: 28, width: 180, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 6, marginBottom: 8 }} />
          <div style={{ height: 16, width: 120, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 4 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
          {[1,2,3].map(i => <div key={i} style={{ height: 140, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)' }} />)}
        </div>
      </ShopLayout>
    )
  }

  if (!shopId) {
    return (
      <ShopLayout>
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          minHeight: 300, textAlign: 'center', backgroundColor: 'rgba(255,77,77,0.04)',
          border: '1px dashed rgba(255,77,77,0.2)', borderRadius: 16, padding: 32,
        }}>
          <div style={{ fontSize: 40, marginBottom: 14 }}>⚠️</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'white', marginBottom: 8 }}>ไม่พบร้านที่คุณเป็นเจ้าของหรือผู้จัดการ</div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', maxWidth: 360, lineHeight: 1.7 }}>
            {shopError || <>บัญชีนี้ ({user?.email}) ไม่ได้เป็นเจ้าของหรือผู้จัดการของร้านใดในระบบ หรือถูกระงับอยู่ — ลองออกจากระบบแล้วเข้าใหม่
            ถ้ายังเจอปัญหานี้อยู่ ติดต่อเจ้าของร้าน</>}
          </div>
        </div>
      </ShopLayout>
    )
  }

  return (
    <ShopLayout>
      {modal?.type === 'add' && shopId && (
        <AddEmployeeModal shopId={shopId} roles={roles} canSetRate={rates !== null} onSaved={w => { setModal(null); setPageErr(w ?? ''); load() }} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'edit' && (
        <EditEmployeeModal employee={modal.employee} hourlyRate={rates ? { value: rates.get(modal.employee.id) ?? null } : null} roles={roles} initialTab={modal.tab} onSaved={() => { setModal(null); load() }} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'history' && (
        <EmployeeHistoryModal employeeId={modal.employee.id} employeeName={modal.employee.name} hourlyRate={rates?.get(modal.employee.id) ?? null} canCorrect={myRole === 'owner'} onClose={() => setModal(null)} />
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 32, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'white', marginBottom: 6 }}>พนักงานและ PIN</div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)' }}>
            {listFailed ? 'ยังไม่ทราบจำนวน' : `${totalActive} คน${totalWorking > 0 ? ` • ${totalWorking} กำลังทำงาน` : ''}`}
          </div>
          {/* lateness is worked out on the attendance tab; people look for it here first */}
          {!solo && (
            <a href="/cafe?tab=staff" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14, color: GOLD }}>
              ใครมาวันนี้ ใครมาสาย →
            </a>
          )}
        </div>
        <button
          onClick={() => setModal({ type: 'add' })}
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '10px 20px', borderRadius: 9, border: 'none',
            backgroundColor: GOLD, color: '#000', fontSize: 14, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          + เพิ่มพนักงาน
        </button>
      </div>

      {loadErr && (
        <div role="alert" style={{ marginBottom: 16, padding: '10px 14px', borderRadius: 9, border: '1px solid rgba(255,77,77,0.3)', backgroundColor: 'rgba(255,77,77,0.08)', color: '#ff8080', fontSize: 13 }}>{loadErr}</div>
      )}
      {pageErr && (
        <div role="alert" style={{ marginBottom: 16, padding: '10px 14px', borderRadius: 9, border: '1px solid rgba(255,77,77,0.3)', backgroundColor: 'rgba(255,77,77,0.08)', color: '#ff8080', fontSize: 13 }}>{pageErr}</div>
      )}

      {/* Empty state */}
      {employees.length === 0 && !listFailed ? (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          minHeight: 360, textAlign: 'center',
          backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: 16,
          border: '1px dashed rgba(255,255,255,0.08)',
        }}>
          <div style={{ fontSize: 52, marginBottom: 16 }}>🏷️</div>
          <div style={{ fontSize: 20, fontWeight: 700, color: 'white', marginBottom: 8 }}>ยังไม่มีพนักงาน</div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', maxWidth: 320, lineHeight: 1.7, marginBottom: 24 }}>
            เพิ่มพนักงานเพื่อให้แต่ละคนเข้าใช้งาน POS ด้วย PIN ของตัวเอง
          </div>
          <button
            onClick={() => setModal({ type: 'add' })}
            style={{ padding: '12px 28px', borderRadius: 9, border: 'none', backgroundColor: GOLD, color: '#000', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            + เพิ่มพนักงานคนแรก
          </button>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 14 }}>พนักงานใช้ PIN 4 หลักเดียวกันทั้งหน้าขายและลงเวลา</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 14 }}>
          {employees.map(emp => (
            <EmployeeCard
              key={emp.id}
              employee={emp}
              activeShift={activeShiftMap.get(emp.id) ?? null}
              canManage={roles.includes(emp.role)}
              onEdit={() => setModal({ type: 'edit', employee: emp, tab: 'info' })}
              onChangePin={() => setModal({ type: 'edit', employee: emp, tab: 'pin' })}
              onHistory={() => setModal({ type: 'history', employee: emp })}
              onToggleActive={() => handleToggleActive(emp)}
            />
          ))}
        </div>
      )}
    </ShopLayout>
  )
}
