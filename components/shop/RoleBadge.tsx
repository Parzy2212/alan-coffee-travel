import React from 'react'

type Role = 'owner' | 'manager' | 'cashier' | 'viewer'

const CONFIG: Record<Role, { label: string; icon: string; bg: string; color: string; border: string }> = {
  owner:   { label: 'เจ้าของ',   icon: '👑', bg: 'color-mix(in srgb, var(--site-river) 15%, transparent)',  color: 'var(--site-river)',  border: 'color-mix(in srgb, var(--site-river) 35%, transparent)'  },
  manager: { label: 'ผู้จัดการ', icon: '🔧', bg: 'color-mix(in srgb, var(--site-info) 12%, transparent)',  color: 'var(--site-info)',  border: 'color-mix(in srgb, var(--site-info) 30%, transparent)'   },
  cashier: { label: 'แคชเชียร์', icon: '💼', bg: 'color-mix(in srgb, var(--site-ok) 12%, transparent)',  color: 'var(--site-ok)',  border: 'color-mix(in srgb, var(--site-ok) 30%, transparent)'   },
  viewer:  { label: 'ผู้ดู',     icon: '👁️', bg: 'color-mix(in srgb, var(--site-info) 12%, transparent)', color: 'var(--site-info)',  border: 'color-mix(in srgb, var(--site-info) 25%, transparent)' },
}

interface RoleBadgeProps {
  role: string
  size?: 'sm' | 'md'
}

export function RoleBadge({ role, size = 'md' }: RoleBadgeProps) {
  const c = CONFIG[role as Role] ?? CONFIG.viewer
  const fontSize = size === 'sm' ? 11 : 12
  const padding  = size === 'sm' ? '2px 7px' : '3px 9px'
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding, borderRadius: 6,
      backgroundColor: c.bg,
      border: `1px solid ${c.border}`,
      color: c.color,
      fontSize, fontWeight: 600,
      whiteSpace: 'nowrap',
    }}>
      <span style={{ fontSize: fontSize - 1 }}>{c.icon}</span>
      {c.label}
    </span>
  )
}
