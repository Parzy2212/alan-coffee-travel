'use client'

import { useRef, useState } from 'react'
import { DropMenu } from '@/components/DropMenu'
import { RoleBadge } from './RoleBadge'
import { buildInviteLink } from '@/lib/invitations'
import { CTL, WARN } from '@/lib/site-colors'

const CARD: React.CSSProperties = { backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-line)', borderRadius: 16, padding: 24, marginBottom: 24 }

export type Invitation = {
  id: string
  email: string
  role: string
  status: string
  expires_at: string
  created_at: string
  token: string
}

interface PendingInvitationsProps {
  invitations: Invitation[]
  onRevoke: (inv: Invitation) => void
  onResend: (inv: Invitation) => void
}

function daysUntil(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000))
}

function daysSince(iso: string): string {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  if (d === 0) return 'วันนี้'
  if (d === 1) return 'เมื่อวาน'
  return `${d} วันที่แล้ว`
}

function InvitationRow({ inv, onRevoke, onResend }: { inv: Invitation; onRevoke: () => void; onResend: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [copied, setCopied]     = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const left    = daysUntil(inv.expires_at)
  const urgent  = left <= 2

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildInviteLink(inv.token))
      setCopied(true); setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderBottom: '1px solid var(--site-line)' }}>
      {/* Status dot */}
      <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: urgent ? WARN : CTL, flexShrink: 0 }} />

      {/* Email + meta */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: 'var(--site-text)', fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inv.email}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
          <RoleBadge role={inv.role} size="sm" />
          <span style={{ color: 'var(--site-sec)', fontSize: 11 }}>ส่งเมื่อ {daysSince(inv.created_at)}</span>
          <span style={{ color: urgent ? 'var(--site-warn)' : 'var(--site-mute)', fontSize: 11 }}>
            {left > 0 ? `หมดอายุใน ${left} วัน` : 'หมดอายุแล้ว'}
          </span>
        </div>
      </div>

      {/* Copy button */}
      <button
        onClick={handleCopy}
        style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 6, border: '1px solid var(--site-line)', backgroundColor: copied ? 'color-mix(in srgb, var(--site-ok) 10%, transparent)' : 'var(--site-raised)', color: copied ? 'var(--site-ok)' : 'var(--site-mute)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.2s' }}
      >
        {copied ? 'คัดลอกแล้ว ✓' : 'คัดลอกลิงก์'}
      </button>

      {/* Actions menu */}
      <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
        <button
          onClick={() => setMenuOpen(v => !v)}
          style={{ width: 30, height: 30, borderRadius: 6, border: '1px solid var(--site-line)', backgroundColor: menuOpen ? 'var(--site-raised)' : 'var(--site-raised)', color: 'var(--site-sec)', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >⋮</button>
        {menuOpen && (
          <DropMenu minWidth={140}>
            <button onClick={() => { setMenuOpen(false); onResend() }} style={{ display: 'block', width: '100%', padding: '9px 14px', background: 'none', border: 'none', color: 'var(--site-sec)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--site-raised)')}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}>
              🔄 ต่ออายุ 7 วัน
            </button>
            <button onClick={() => { setMenuOpen(false); onRevoke() }} style={{ display: 'block', width: '100%', padding: '9px 14px', background: 'none', border: 'none', color: 'var(--site-bad)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--site-bad) 8%, transparent)')}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}>
              ✕ ยกเลิกคำเชิญ
            </button>
          </DropMenu>
        )}
      </div>
    </div>
  )
}

export function PendingInvitations({ invitations, onRevoke, onResend }: PendingInvitationsProps) {
  if (invitations.length === 0) {
    return (
      <div style={CARD}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--site-text)', marginBottom: 16 }}>คำเชิญที่รอตอบรับ</div>
        <div style={{ color: 'var(--site-sec)', fontSize: 13, padding: '12px 0' }}>ไม่มีคำเชิญที่รอตอบรับ</div>
      </div>
    )
  }
  return (
    <div style={CARD}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--site-text)' }}>คำเชิญที่รอตอบรับ</div>
          <div style={{ fontSize: 12, color: 'var(--site-sec)', marginTop: 2 }}>{invitations.length} คำเชิญรอผู้รับ</div>
        </div>
      </div>
      <div>
        {invitations.map(inv => (
          <InvitationRow key={inv.id} inv={inv} onRevoke={() => onRevoke(inv)} onResend={() => onResend(inv)} />
        ))}
      </div>
    </div>
  )
}
