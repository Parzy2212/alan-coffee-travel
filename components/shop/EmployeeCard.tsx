'use client'

import { useEffect, useRef, useState } from 'react'
import { DropMenu } from '@/components/DropMenu'
import type { EmployeeRow } from './EditEmployeeModal'
import { CTL, MAIN, tint } from '@/lib/site-colors'
import { stillOpenTooLong } from '@/lib/shift-hours'

type ActiveShift = { id: string; clocked_in: string }

interface EmployeeCardProps {
  employee: EmployeeRow
  activeShift: ActiveShift | null
  canManage: boolean
  onEdit: () => void
  onChangePin: () => void
  onHistory: () => void
  onToggleActive: () => void
}

function timeAgoShort(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  if (h > 0) return `${h} ชม. ${m} น.`
  return `${m} น.`
}

function fmtDay(iso: string) {
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
}

export function EmployeeCard({ employee, activeShift, canManage, onEdit, onChangePin, onHistory, onToggleActive }: EmployeeCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const initial    = employee.name.trim()[0]?.toUpperCase() ?? '?'
  const isWorking  = !!activeShift && employee.is_active
  const forgot     = isWorking && stillOpenTooLong(activeShift.clocked_in)
  const atWork     = isWorking && !forgot
  const statusColor = forgot ? 'var(--site-warn)' : atWork ? 'var(--site-ok)' : null
  const roleLabel  = employee.role === 'manager' ? 'ผู้จัดการ' : 'พนักงาน'
  const roleIcon   = employee.role === 'manager' ? '👨‍💼' : '👨‍🍳'

  useEffect(() => {
    if (!menuOpen) return
    const handler = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuOpen])

  const menuActions: { label: string; icon: string; action: () => void; danger?: boolean; disabled?: boolean }[] = [
    { label: 'แก้ไขข้อมูล',  icon: '✏️',  action: onEdit },
    { label: 'เปลี่ยน PIN',  icon: '🔑',  action: onChangePin },
    { label: 'ดูประวัติ',    icon: '📊',  action: onHistory },
    { label: employee.is_active ? 'ปิดการใช้งาน' : 'เปิดการใช้งาน', icon: employee.is_active ? '🔴' : '🟢', action: onToggleActive },
  ].filter(a => canManage || a.action === onHistory)

  return (
    <div style={{
      backgroundColor: atWork ? 'color-mix(in srgb, var(--site-ok) 4%, transparent)' : 'var(--site-raised)',
      border: `1px solid ${atWork ? 'color-mix(in srgb, var(--site-ok) 20%, transparent)' : employee.is_active ? 'var(--site-line)' : 'var(--site-line)'}`,
      borderRadius: 14, padding: 20, position: 'relative',
      opacity: employee.is_active ? 1 : 0.5,
      transition: 'all 0.2s',
    }}>
      {/* Top row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Avatar */}
          <div style={{
            width: 44, height: 44, borderRadius: '50%',
            backgroundColor: atWork ? 'color-mix(in srgb, var(--site-ok) 15%, transparent)' : 'color-mix(in srgb, var(--site-river) 10%, transparent)',
            border: `2px solid ${atWork ? 'color-mix(in srgb, var(--site-ok) 40%, transparent)' : 'color-mix(in srgb, var(--site-river) 25%, transparent)'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <span style={{ color: atWork ? 'var(--site-ok)' : MAIN, fontSize: 17, fontWeight: 700 }}>{initial}</span>
          </div>
          <div>
            <div style={{ color: 'var(--site-text)', fontSize: 15, fontWeight: 700, marginBottom: 3 }}>{employee.name}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12 }}>{roleIcon}</span>
              <span style={{ color: 'var(--site-sec)', fontSize: 12 }}>{roleLabel}</span>
            </div>
          </div>
        </div>

        {/* Actions menu */}
        <div ref={menuRef} style={{ position: 'relative' }}>
          <button
            onClick={() => setMenuOpen(v => !v)}
            style={{
              width: 32, height: 32, borderRadius: 8, border: '1px solid var(--site-line)',
              backgroundColor: menuOpen ? 'var(--site-raised)' : 'var(--site-raised)',
              color: 'var(--site-sec)', cursor: 'pointer', fontSize: 14,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            ⋮
          </button>
          {menuOpen && (
            <DropMenu minWidth={160}>
              {menuActions.map(a => (
                <button
                  key={a.label}
                  onClick={() => { if (!a.disabled) { setMenuOpen(false); a.action() } }}
                  disabled={a.disabled}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    width: '100%', padding: '10px 14px', background: 'none', border: 'none',
                    color: a.disabled ? 'var(--site-mute)' : a.danger ? 'var(--site-bad)' : 'var(--site-sec)',
                    fontSize: 13, cursor: a.disabled ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit', textAlign: 'left',
                    transition: 'background-color 0.1s',
                  }}
                  onMouseEnter={e => { if (!a.disabled) e.currentTarget.style.backgroundColor = 'var(--site-raised)' }}
                  onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
                >
                  <span>{a.icon}</span>
                  <span>{a.label}</span>
                  {a.disabled && <span style={{ fontSize: 10, color: 'var(--site-sec)', marginLeft: 'auto' }}>ทำงานอยู่</span>}
                </button>
              ))}
            </DropMenu>
          )}
        </div>
      </div>

      {/* PIN dots */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <span style={{ color: 'var(--site-sec)', fontSize: 11, fontWeight: 600 }}>PIN</span>
        <div style={{ display: 'flex', gap: 5 }}>
          {[0,1,2,3].map(i => (
            <div key={i} style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: CTL }} />
          ))}
        </div>
      </div>

      {/* Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{
          width: 8, height: 8, borderRadius: '50%',
          backgroundColor: statusColor ?? CTL, flexShrink: 0,
          boxShadow: statusColor ? `0 0 6px ${tint(statusColor, 53)}` : 'none',
        }} />
        <span style={{ color: statusColor ?? 'var(--site-mute)', fontSize: 13, fontWeight: isWorking ? 600 : 400 }}>
          {forgot
            ? `อาจลืมลงเวลาออก เข้างานไว้ตั้งแต่ ${fmtDay(activeShift.clocked_in)}`
            : isWorking
            ? `กำลังทำงาน — เข้า ${fmtTime(activeShift!.clocked_in)} (${timeAgoShort(activeShift!.clocked_in)})`
            : employee.is_active ? 'ไม่ได้ทำงาน' : 'ปิดการใช้งาน'}
        </span>
      </div>
    </div>
  )
}
