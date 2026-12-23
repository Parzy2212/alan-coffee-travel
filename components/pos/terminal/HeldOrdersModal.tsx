'use client'

import { useRef, useState, useMemo } from 'react'
import type { HeldOrder } from '@/components/pos/terminal/types'
import { GOLD, RED, fmtLak, fmtTimeAgo } from '@/components/pos/terminal/helpers'

type HeldSort = 'recent' | 'oldest' | 'name'

function timeUntilExpiry(expiresAt: string): { label: string; soon: boolean } {
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (ms <= 0) return { label: 'หมดอายุ', soon: true }
  const mins = Math.floor(ms / 60000)
  const hours = Math.floor(mins / 60)
  const soon = ms < 30 * 60 * 1000
  if (hours > 0) return { label: `หมดใน ${hours}ชม. ${mins % 60}น.`, soon }
  return { label: `หมดใน ${mins} นาที`, soon }
}

export function HeldOrdersModal({ heldOrders, onResume, onDelete, onClose, error, loadError }: {
  heldOrders: HeldOrder[]
  onResume: (held: HeldOrder) => Promise<boolean>
  onDelete: (id: string) => void
  onClose: () => void
  error: string | null
  loadError: string | null
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [sort,   setSort]   = useState<HeldSort>('recent')

  const filtered = useMemo(() => {
    let list = [...heldOrders]
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(h =>
        (h.customer_name ?? '').toLowerCase().includes(q) ||
        (h.table_number  ?? '').toLowerCase().includes(q) ||
        h.cart_items.some(i => i.recipe.product_name.toLowerCase().includes(q))
      )
    }
    if (sort === 'recent')  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    if (sort === 'oldest')  list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    if (sort === 'name') {
      list.sort((a, b) => {
        const na = a.customer_name ?? a.table_number ?? ''
        const nb = b.customer_name ?? b.table_number ?? ''
        return na.localeCompare(nb, 'th')
      })
    }
    return list
  }, [heldOrders, search, sort])

  return (
    <div
      ref={overlayRef}
      onClick={e => { if (e.target === overlayRef.current) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 210, backgroundColor: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div style={{ backgroundColor: '#131313', border: `1px solid ${GOLD}44`, borderRadius: 16, width: '100%', maxWidth: 500, maxHeight: '85dvh', display: 'flex', flexDirection: 'column' }}>

        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#fff' }}>
              ออเดอร์พัก
              {heldOrders.length > 0 && (
                <span style={{ marginLeft: 8, backgroundColor: `${GOLD}22`, color: GOLD, borderRadius: 999, padding: '1px 9px', fontSize: 12, fontWeight: 800 }}>
                  {heldOrders.length}
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginTop: 2 }}>แตะ “เรียกคืน” เพื่อดึงกลับมาในตะกร้า</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 22, cursor: 'pointer' }}>×</button>
        </div>

        {/* Search + Sort bar */}
        {heldOrders.length > 0 && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, display: 'flex', gap: 8 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'rgba(255,255,255,0.2)', pointerEvents: 'none' }}>🔍</span>
              <input
                value={search} onChange={e => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อ / โต๊ะ / เมนู"
                style={{ width: '100%', padding: '7px 8px 7px 30px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }}
              />
              {search && (
                <button onClick={() => setSearch('')} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(255,255,255,0.3)', fontSize: 16, cursor: 'pointer', padding: 0, lineHeight: 1 }}>×</button>
              )}
            </div>
            <select value={sort} onChange={e => setSort(e.target.value as HeldSort)}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.6)', fontSize: 12, outline: 'none', cursor: 'pointer' }}>
              <option value="recent">ล่าสุด</option>
              <option value="oldest">เก่าสุด</option>
              <option value="name">ชื่อ</option>
            </select>
          </div>
        )}

        {(error || loadError) && (
          <div role="alert" style={{ margin: '0 20px 10px', fontSize: 13, color: RED, lineHeight: 1.5 }}>
            {error ?? loadError}
          </div>
        )}
        {/* List */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {filtered.length === 0 && loadError ? null : filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 12, opacity: 0.3 }}>📋</div>
              <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.25)' }}>
                {search ? `ไม่พบ "${search}"` : 'ยังไม่มีออเดอร์ที่พักไว้'}
              </div>
            </div>
          ) : filtered.map(held => {
            const label = held.table_number
              ? `โต๊ะ ${held.table_number}${held.customer_name ? ' · ' + held.customer_name : ''}`
              : (held.customer_name ?? 'ไม่ระบุ')
            const itemCount = held.cart_items.reduce((s, i) => s + i.qty, 0)
            const expiry    = timeUntilExpiry(held.expires_at)
            const preview   = held.cart_items.slice(0, 3).map(i => `${i.qty}× ${i.recipe.product_name}`).join(', ') + (held.cart_items.length > 3 ? ` +${held.cart_items.length - 3}` : '')
            return (
              <div key={held.id} style={{ padding: '14px 18px', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</div>
                      {expiry.soon && (
                        <span style={{ flexShrink: 0, fontSize: 10, color: '#e07070', backgroundColor: 'rgba(220,80,80,0.12)', border: '1px solid rgba(220,80,80,0.2)', borderRadius: 4, padding: '1px 6px', fontWeight: 700 }}>
                          {expiry.label}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', marginBottom: 3 }}>
                      {itemCount} รายการ · {fmtLak(held.total_lak)} · พัก {fmtTimeAgo(held.created_at)}
                    </div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</div>
                    {!expiry.soon && (
                      <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.18)', marginTop: 2 }}>{expiry.label}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <button
                      onClick={async () => { if (await onResume(held)) onClose() }}
                      style={{ height: 48, padding: '0 18px', borderRadius: 10, border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = `${GOLD}24` }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = `${GOLD}14` }}
                    >
                      ↩️ เรียกคืน
                    </button>
                    <button
                      onClick={() => onDelete(held.id)}
                      style={{ width: 48, height: 48, borderRadius: 10, border: '1px solid rgba(220,80,80,0.25)', backgroundColor: 'rgba(220,80,80,0.08)', color: '#e07070', fontSize: 17, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.15)' }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.08)' }}
                      title="ลบออเดอร์"
                    >🗑️</button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
