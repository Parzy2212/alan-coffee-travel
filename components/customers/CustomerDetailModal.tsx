'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Customer, LoyaltyTransaction } from '@/lib/customers'
import { getCustomerOrders, getEarnedPoints, getLoyaltySettings, getLoyaltyTransactions, updateCustomer } from '@/lib/customers'
import { VipBadge } from './VipBadge'
import { BAD, LINE, MAIN, OK, tint } from '@/lib/site-colors'
import { isBirthdayToday, fmtLastVisit, nextLevel, TIER_META } from '@/lib/loyalty'

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 8,
  border: `1px solid ${LINE}`, backgroundColor: 'var(--site-bg)',
  color: 'var(--site-text)', fontSize: 13, boxSizing: 'border-box',
}

function Label({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 10, color: 'var(--site-mute)', marginBottom: 4,  }}>{children}</div>
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{
      flex: 1, padding: '12px 14px', borderRadius: 12,
      backgroundColor: 'var(--site-raised)',
      border: '1px solid var(--site-line)',
    }}>
      <div style={{ fontSize: 10, color: 'var(--site-mute)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: color ?? 'var(--site-text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--site-mute)', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

export interface CustomerDetailModalProps {
  customer: Customer
  shopId: string | null
  onClose: () => void
  onUpdated: (c: Customer) => void
}

type Order = { id: string; queue_number: number | null; status: string; total_lak: number | null; created_at: string }

export function CustomerDetailModal({ customer: init, shopId, onClose, onUpdated }: CustomerDetailModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const [c,       setC]       = useState<Customer>(init)
  const [tab,     setTab]     = useState<'profile' | 'orders' | 'loyalty'>('profile')
  const [editing, setEditing] = useState(false)
  const [form,    setForm]    = useState({
    name:     init.name ?? '',
    email:    init.email ?? '',
    birthday: init.birthday ?? '',
    notes:    init.notes ?? '',
    phone:    init.phone ?? '',
  })
  const [saving,  setSaving]  = useState(false)
  const [err,     setErr]     = useState('')
  const [orders,  setOrders]  = useState<Order[]>([])
  const [txns,    setTxns]    = useState<LoyaltyTransaction[]>([])
  const [loading, setLoading] = useState(false)
  const [loadErr, setLoadErr] = useState('')

  const birthday = isBirthdayToday(c.birthday)
  const { color: tierColor } = TIER_META[c.vip_tier]

  const loadTab = useCallback(async (t: typeof tab) => {
    setLoadErr('')
    try {
      if (t === 'orders' && orders.length === 0) {
        setLoading(true)
        setOrders((await getCustomerOrders(c.id, 10)) as Order[])
      }
      if (t === 'loyalty' && txns.length === 0) {
        setLoading(true)
        setTxns(await getLoyaltyTransactions(c.id, 20))
      }
    } catch (e) {
      setLoadErr(`โหลดข้อมูลไม่ได้: ${e instanceof Error ? e.message : String(e)}`)
    }
    setLoading(false)
  }, [c.id, orders.length, txns.length])

  useEffect(() => { void loadTab(tab) }, [tab, loadTab])

  async function handleSave() {
    setSaving(true); setErr('')
    try {
      const updated = await updateCustomer(c.id, {
        name:     form.name || null,
        email:    form.email || null,
        birthday: form.birthday || null,
        notes:    form.notes || null,
        phone:    form.phone || null,
      })
      setC(updated)
      onUpdated(updated)
      setEditing(false)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด')
    }
    setSaving(false)
  }

  const [toNext, setToNext] = useState('')
  useEffect(() => {
    if (!shopId) return
    let stale = false
    Promise.all([getEarnedPoints(c.id), getLoyaltySettings(shopId)]).then(([earned, settings]) => {
      const next = nextLevel(c.vip_tier, earned, settings)
      if (!stale) setToNext(next ? `อีก ${next.need.toLocaleString()} แต้ม → ${TIER_META[next.tier].label}` : '')
    }, e => {
      console.warn('[CustomerDetailModal] next level:', e)
      if (!stale) setToNext('โหลดระดับถัดไปไม่ได้')
    })
    return () => { stale = true }
  }, [c.id, c.vip_tier, c.loyalty_points, shopId])

  return (
    <div
      ref={overlayRef}
      onClick={e => { if (e.target === overlayRef.current) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 600,
        backgroundColor: 'rgba(0,0,0,0.85)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
      }}
    >
      <div style={{
        backgroundColor: 'var(--site-card)', border: `1px solid ${tint(MAIN, 27)}`,
        borderRadius: 18, width: '100%', maxWidth: 520,
        maxHeight: '92vh', overflow: 'hidden',
        display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 64px rgba(20, 32, 29, 0.18)',
      }}>
        {/* ── Header ── */}
        <div style={{
          padding: '20px 24px 16px',
          borderBottom: '1px solid var(--site-line)',
          background: birthday ? `linear-gradient(135deg, ${tint(MAIN, 3)}, transparent)` : undefined,
        }}>
          {birthday && (
            <div style={{ fontSize: 11, color: MAIN, fontWeight: 700, marginBottom: 8 }}>
              🎂 วันเกิดวันนี้!
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 52, height: 52, borderRadius: '50%',
              backgroundColor: tint(tierColor, 13), border: `2px solid ${tint(tierColor, 33)}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 22, fontWeight: 700, color: tierColor, flexShrink: 0,
            }}>
              {(c.name ?? '?')[0]?.toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--site-text)' }}>{c.name ?? '—'}</span>
                <VipBadge tier={c.vip_tier} size="md" />
              </div>
              <div style={{ fontSize: 13, color: 'var(--site-mute)' }}>
                {c.phone ?? '—'} {c.email ? `· ${c.email}` : ''} · {fmtLastVisit(c.last_visit)}
              </div>
            </div>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--site-mute)', fontSize: 22, cursor: 'pointer', padding: '2px 6px', lineHeight: 1 }}>×</button>
          </div>
        </div>

        {/* ── Stats ── */}
        <div style={{ padding: '14px 24px', display: 'flex', gap: 10, borderBottom: '1px solid var(--site-line)' }}>
          <StatCard label="คะแนน" value={c.loyalty_points.toLocaleString()} sub={toNext} color={MAIN} />
          <StatCard label="ยอดรวม" value={(c.lifetime_spend_lak ?? 0).toLocaleString()} sub="LAK" />
          <StatCard label="ครั้งที่มา" value={String(c.visit_count ?? 0)} sub="ครั้ง" />
        </div>

        {/* ── Tabs ── */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--site-line)', padding: '0 24px' }}>
          {(['profile', 'orders', 'loyalty'] as const).map(t => {
            const labels = { profile: 'โปรไฟล์', orders: 'ออเดอร์', loyalty: 'คะแนน' }
            return (
              <button key={t} onClick={() => setTab(t)} style={{
                padding: '12px 16px', background: 'none', border: 'none',
                borderBottom: tab === t ? `2px solid ${MAIN}` : '2px solid transparent',
                color: tab === t ? MAIN : 'var(--site-mute)',
                fontSize: 13, fontWeight: tab === t ? 700 : 400,
                cursor: 'pointer', transition: 'all 0.15s', marginBottom: -1,
              }}>{labels[t]}</button>
            )
          })}
        </div>

        {/* ── Tab content ── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px 24px' }}>
          {loadErr && tab !== 'profile' && <div role="alert" style={{ fontSize: 12, color: BAD, marginBottom: 10 }}>{loadErr}</div>}

          {tab === 'profile' && (
            editing ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div><Label>ชื่อ</Label><input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={inputStyle} /></div>
                  <div><Label>เบอร์โทร</Label><input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} style={inputStyle} /></div>
                  <div><Label>อีเมล</Label><input value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} style={inputStyle} type="email" /></div>
                  <div><Label>วันเกิด</Label><input value={form.birthday} onChange={e => setForm(f => ({ ...f, birthday: e.target.value }))} style={inputStyle} type="date" /></div>
                </div>
                <div><Label>หมายเหตุ</Label><textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} /></div>
                {err && <div style={{ fontSize: 12, color: BAD }}>{err}</div>}
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={handleSave} disabled={saving} style={{ flex: 1, height: 44, borderRadius: 10, border: 'none', backgroundColor: MAIN, color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
                    {saving ? 'บันทึก...' : 'บันทึก'}
                  </button>
                  <button onClick={() => setEditing(false)} style={{ flex: 1, height: 44, borderRadius: 10, border: `1px solid ${LINE}`, backgroundColor: 'transparent', color: 'var(--site-sec)', cursor: 'pointer' }}>ยกเลิก</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {([
                    ['ชื่อ', c.name],
                    ['เบอร์โทร', c.phone],
                    ['อีเมล', c.email],
                    ['วันเกิด', c.birthday ? new Date(c.birthday).toLocaleDateString('th-TH', { day: 'numeric', month: 'long' }) : null],
                    ['สัญชาติ', c.nationality],
                    ['ภาษา', c.language_pref],
                  ] as [string, string | null][]).map(([lbl, val]) => (
                    <div key={lbl}>
                      <Label>{lbl}</Label>
                      <div style={{ fontSize: 14, color: val ? 'var(--site-text)' : 'var(--site-mute)' }}>{val ?? '—'}</div>
                    </div>
                  ))}
                </div>
                {c.tags && c.tags.length > 0 && (
                  <div>
                    <Label>แท็ก</Label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      {c.tags.map(t => (
                        <span key={t} style={{ padding: '3px 10px', borderRadius: 99, backgroundColor: tint(MAIN, 8), border: `1px solid ${tint(MAIN, 27)}`, color: MAIN, fontSize: 12 }}>{t}</span>
                      ))}
                    </div>
                  </div>
                )}
                {c.notes && (
                  <div>
                    <Label>หมายเหตุ</Label>
                    <div style={{ fontSize: 13, color: 'var(--site-sec)', lineHeight: 1.5 }}>{c.notes}</div>
                  </div>
                )}
                <div style={{ borderTop: '1px solid var(--site-line)', paddingTop: 12 }}>
                  <button onClick={() => setEditing(true)} style={{
                    padding: '9px 20px', borderRadius: 9, cursor: 'pointer',
                    border: `1px solid ${LINE}`, backgroundColor: 'transparent',
                    color: 'var(--site-sec)', fontSize: 13,
                  }}>แก้ไขข้อมูล</button>
                </div>
              </div>
            )
          )}

          {tab === 'orders' && (
            loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {Array.from({ length: 5 }).map((_, i) => <div key={i} style={{ height: 54, borderRadius: 10, backgroundColor: 'var(--site-raised)', animation: 'pulse 1.5s infinite' }} />)}
              </div>
            ) : orders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--site-mute)' }}>ยังไม่มีออเดอร์</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {orders.map(o => (
                  <div key={o.id} style={{ padding: '11px 14px', borderRadius: 10, backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-text)' }}>
                        #{String(o.queue_number ?? '?').padStart(3, '0')}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--site-mute)', marginTop: 2 }}>
                        {new Date(o.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: OK, fontVariantNumeric: 'tabular-nums' }}>
                        {(o.total_lak ?? 0).toLocaleString()} ₭
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'loyalty' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => <div key={i} style={{ height: 50, borderRadius: 10, backgroundColor: 'var(--site-raised)', animation: 'pulse 1.5s infinite' }} />)
              ) : txns.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 40, color: 'var(--site-mute)' }}>ยังไม่มีประวัติคะแนน</div>
              ) : (
                txns.map(t => {
                  const isEarn = t.type === 'earn'
                  return (
                    <div key={t.id} style={{ padding: '11px 14px', borderRadius: 10, backgroundColor: 'var(--site-raised)', border: '1px solid var(--site-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>{t.description ?? t.type}</div>
                        <div style={{ fontSize: 10, color: 'var(--site-mute)', marginTop: 2 }}>
                          {new Date(t.created_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: isEarn ? OK : BAD, fontVariantNumeric: 'tabular-nums' }}>
                        {isEarn ? '+' : ''}{t.points.toLocaleString()} pts
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
