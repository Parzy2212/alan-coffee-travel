'use client'

import { tint } from '@/lib/site-colors'
import { EVENT_TYPES } from './ActivityFilters'

export type AccountEvent = {
  id: string
  event_type: string
  description: string | null
  ip_address: string | null
  user_agent: string | null
  created_at: string
}

const EVENT_MAP = Object.fromEntries(EVENT_TYPES.map(t => [t.value, t]))

const EVENT_COLORS: Record<string, string> = {
  login:                    'var(--site-ok)',
  logout:                   'var(--site-mute)',
  password_changed:         'var(--site-river)',
  password_reset:           'var(--site-river)',
  profile_updated:          'var(--site-info)',
  sessions_revoked:         'var(--site-warn)',
  shop_settings_updated:    'var(--site-info)',
  team_invitation_sent:     'var(--site-alt)',
  team_invitation_accepted: 'var(--site-ok)',
  account_deleted:          'var(--site-bad)',
}

function parseUA(ua: string | null): string {
  if (!ua) return ''
  if (/iPhone|iPad/.test(ua)) return 'iOS'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Mac OS X/.test(ua)) return 'macOS'
  if (/Linux/.test(ua)) return 'Linux'
  return ''
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' })
}

function dayKey(iso: string): string {
  const d = new Date(iso)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

function dayLabel(key: string): string {
  const d = new Date(key)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1)
  if (d.getTime() === today.getTime()) return 'วันนี้'
  if (d.getTime() === yesterday.getTime()) return 'เมื่อวาน'
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Vientiane' })
}

interface Props {
  events: AccountEvent[]
  page: number
  pageSize: number
}

export function ActivityTimeline({ events, page, pageSize }: Props) {
  const pageEvents = events.slice(page * pageSize, (page + 1) * pageSize)

  if (events.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <div style={{ fontSize: 40, marginBottom: 16 }}>📋</div>
        <div style={{ color: 'var(--site-sec)', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>ไม่พบกิจกรรมในช่วงนี้</div>
        <div style={{ color: 'var(--site-sec)', fontSize: 13 }}>ลองเปลี่ยนช่วงเวลาหรือประเภทกิจกรรม</div>
      </div>
    )
  }

  // Group by day
  const groups: { key: string; events: AccountEvent[] }[] = []
  const seen = new Map<string, number>()
  for (const ev of pageEvents) {
    const k = dayKey(ev.created_at)
    if (!seen.has(k)) { seen.set(k, groups.length); groups.push({ key: k, events: [] }) }
    groups[seen.get(k)!].events.push(ev)
  }

  return (
    <div>
      {groups.map(g => (
        <div key={g.key} style={{ marginBottom: 24 }}>
          {/* Date header */}
          <div style={{
            fontSize: 12, fontWeight: 700, color: 'var(--site-sec)',
            marginBottom: 8,
            paddingBottom: 6, borderBottom: '1px solid var(--site-line)',
          }}>
            {dayLabel(g.key)}
          </div>

          {/* Events */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {g.events.map(ev => {
              const cfg = EVENT_MAP[ev.event_type] ?? { icon: '•', label: ev.event_type }
              const color = EVENT_COLORS[ev.event_type] ?? 'var(--site-mute)'
              const device = parseUA(ev.user_agent)
              return (
                <div key={ev.id} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12,
                  padding: '10px 12px', borderRadius: 8,
                  transition: 'background-color 0.1s',
                }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--site-raised)')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <div style={{
                    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                    backgroundColor: tint(color, 9), border: `1px solid ${tint(color, 19)}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 14,
                  }}>
                    {cfg.icon}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ color: 'var(--site-text)', fontSize: 13, fontWeight: 500 }}>{cfg.label}</span>
                      {device && <span style={{ color: 'var(--site-sec)', fontSize: 11 }}>{device}</span>}
                    </div>
                    {ev.description && (
                      <div style={{ color: 'var(--site-sec)', fontSize: 12, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {ev.description}
                      </div>
                    )}
                    {ev.ip_address && (
                      <div style={{ color: 'var(--site-sec)', fontSize: 11, marginTop: 2, fontFamily: 'monospace' }}>
                        {ev.ip_address}
                      </div>
                    )}
                  </div>
                  <div style={{ color: 'var(--site-sec)', fontSize: 12, flexShrink: 0, paddingTop: 1 }}>
                    {formatTime(ev.created_at)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
