'use client'

import { useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { isNotShopStaff, NOT_SHOP_STAFF_TEXT, authClient } from '@/lib/supabase-auth'
import { pinWaitText } from '@/lib/employee-pin'
import type { TodayOrder, QueueEntry, QueueAction } from '@/components/pos/terminal/types'
import { RED, fmtQueue, fmtLak, popupInput, GOLD, GREEN, PAY_METHODS, fmtTime } from '@/components/pos/terminal/helpers'

// Error text for void_order_with_approval (migration 053)
function voidErrorText(e: { message?: string; details?: string; code?: string }): string {
  const msg = e.message ?? ''
  if (isNotShopStaff(msg)) return NOT_SHOP_STAFF_TEXT
  if (msg.includes('PIN_LOCKED')) return `ใส่ PIN ผิดหลายครั้ง รอ ${pinWaitText(e.details)} แล้วลองใหม่`
  if (msg.includes('order not found')) return 'ไม่พบบิลนี้'
  if (msg.includes('another shop')) return 'บิลนี้เป็นของร้านอื่น'
  if (msg.includes('reason')) return 'กรุณาใส่เหตุผล'
  return `ยกเลิกบิลไม่สำเร็จ (${msg || 'เชื่อมต่อไม่ได้'})`
}

function VoidRow({ order, shopId, onVoided }: { order: TodayOrder; shopId: string | null; onVoided: () => void }) {
  const [open,    setOpen]    = useState(false)
  const [reason,  setReason]  = useState('')
  const [pin,     setPin]     = useState('')
  const [loading, setLoading] = useState(false)
  const [errMsg,  setErrMsg]  = useState('')
  const busy = useRef(false)

  function close() {
    if (busy.current) return
    setOpen(false); setReason(''); setPin(''); setErrMsg('')
  }

  async function doVoid() {
    if (busy.current) return
    if (!shopId) { setErrMsg('ยังโหลดข้อมูลร้านไม่เสร็จ ลองใหม่อีกครั้ง'); return }
    if (!reason.trim()) { setErrMsg('กรุณาใส่เหตุผล'); return }
    if (pin.length !== 4) { setErrMsg('ใส่ PIN ผู้จัดการ 4 หลัก'); return }
    busy.current = true; setLoading(true); setErrMsg('')
    try {
      const { data, error } = await authClient.rpc('void_order_with_approval', {
        p_order_id: order.id, p_shop_id: shopId, p_manager_pin: pin, p_reason: reason.trim(),
      })
      if (error) {
        // Not paid any more (e.g. voided on another device): refresh; a voided row unmounts this dialog
        if (error.message?.includes('ORDER_NOT_PAID')) { setErrMsg('บิลนี้ไม่ได้อยู่ในสถานะชำระแล้ว'); setPin(''); onVoided(); return }
        setErrMsg(voidErrorText(error)); setPin(''); return
      }
      const result = data as { ok: boolean; error?: string }
      if (!result?.ok) { setErrMsg('PIN ผู้จัดการไม่ถูกต้อง'); setPin(''); return }
      busy.current = false
      close()
      onVoided()
    } catch {
      setErrMsg('ยกเลิกบิลไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} style={{
        padding: '3px 8px', borderRadius: 4, border: '1px solid rgba(220,80,80,0.3)',
        backgroundColor: 'rgba(220,80,80,0.08)', color: '#e07070', fontSize: 11, cursor: 'pointer',
      }}>Void</button>
      {open && createPortal(
        // Portal: the drawer is transformed, which would trap a fixed overlay inside it
        <div onClick={e => { if (e.target === e.currentTarget) close() }}
          onKeyDown={e => { if (e.key === 'Escape') { e.nativeEvent.stopImmediatePropagation(); close() } }}
          style={{ position: 'fixed', inset: 0, zIndex: 300, backgroundColor: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={e => { e.preventDefault(); void doVoid() }}
            style={{ backgroundColor: '#111', border: `1px solid ${RED}55`, borderRadius: 14, width: '100%', maxWidth: 360, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>ยกเลิกบิล {fmtQueue(order.queue_number)}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>{fmtLak(order.total_lak)} · ต้องใช้ PIN ผู้จัดการ</div>
            </div>
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="เหตุผล (จำเป็น)" maxLength={200}
              autoFocus disabled={loading} style={popupInput} />
            <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="PIN ผู้จัดการ" type="password" inputMode="numeric" autoComplete="off" disabled={loading}
              style={{ ...popupInput, letterSpacing: pin ? '0.4em' : undefined }} />
            {errMsg && <div role="alert" style={{ color: RED, fontSize: 13 }}>{errMsg}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={close} disabled={loading}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 14, cursor: 'pointer' }}>
                ไม่ยกเลิก
              </button>
              <button type="submit" disabled={loading}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: 'none', backgroundColor: RED, color: '#fff', fontSize: 14, fontWeight: 700, cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.6 : 1 }}>
                {loading ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกบิล'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  )
}

function ReprintButton({ order, onReprint, onError }: {
  order: TodayOrder
  onReprint: (order: TodayOrder) => Promise<void>
  onError: (msg: string) => void
}) {
  const [state, setState] = useState<'idle' | 'printing' | 'sent'>('idle')
  async function go() {
    if (state === 'printing') return
    setState('printing'); onError('')
    try {
      await onReprint(order)
      setState('sent')
      setTimeout(() => setState('idle'), 2500)
    } catch (e) {
      setState('idle')
      onError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <button onClick={go} disabled={state === 'printing'} aria-label={`พิมพ์ใบเสร็จบิล ${fmtQueue(order.queue_number)} ซ้ำ`} title="พิมพ์ซ้ำ" style={{
      padding: '3px 8px', borderRadius: 4, border: `1px solid ${GOLD}55`, flexShrink: 0,
      backgroundColor: `${GOLD}14`, color: GOLD, fontSize: 11, cursor: state === 'printing' ? 'wait' : 'pointer',
    }}>{state === 'printing' ? '...' : state === 'sent' ? '✓' : '🖨'}</button>
  )
}

export function OrdersDrawer({ open, onClose, queueEntries, todayOrders, todayTotal, todayCount, shopId, onUpdateQueue, queueError, loadErrors, onVoided, onReprint }: {
  open: boolean
  shopId: string | null
  onClose: () => void
  queueEntries: QueueEntry[]
  todayOrders: TodayOrder[]
  todayTotal: number
  todayCount: number
  onUpdateQueue: (orderId: string, status: QueueAction) => void
  queueError: string | null
  loadErrors: string[]
  onVoided: () => void
  onReprint: (order: TodayOrder) => Promise<void>
}) {
  const [reprintErr, setReprintErr] = useState<Record<string, string>>({})
  return (
    <>
      {open && (
        <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.55)' }} />
      )}
      <div style={{
        position: 'fixed', right: 0, top: 0, bottom: 0, width: 420, zIndex: 201,
        backgroundColor: '#111', borderLeft: '1px solid rgba(255,255,255,0.08)',
        transform: open ? 'translateX(0)' : 'translateX(100%)',
        transition: 'transform 0.24s cubic-bezier(0.4,0,0.2,1)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>คิว &amp; ออเดอร์วันนี้</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        {[queueError, ...loadErrors].map(msg => msg && <div key={msg} role="alert" style={{ padding: '8px 20px', fontSize: 13, color: RED, lineHeight: 1.5 }}>{msg}</div>)}

        {/* Queue section */}
        <div style={{ flex: '0 0 auto', borderBottom: '2px solid rgba(255,255,255,0.07)' }}>
          <div style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', color: queueEntries.length > 0 ? GOLD : 'rgba(255,255,255,0.3)' }}>
              คิวปัจจุบัน {queueEntries.length > 0 && <span style={{ backgroundColor: `${GOLD}22`, color: GOLD, padding: '1px 8px', borderRadius: 999, fontSize: 11, marginLeft: 4 }}>{queueEntries.length}</span>}
            </span>
          </div>
          {queueEntries.length === 0 ? (
            <div style={{ padding: '12px 16px 16px', fontSize: 13, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>ยังไม่มีคิว</div>
          ) : (
            <div style={{ maxHeight: 240, overflowY: 'auto' }}>
              {queueEntries.map(entry => {
                const isMaking = entry.queue_status === 'making'
                const isReady = entry.queue_status === 'ready'
                return (
                  <div key={entry.order_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)', backgroundColor: isReady ? 'rgba(76,186,127,0.06)' : isMaking ? `${GOLD}08` : 'transparent' }}>
                    <div style={{ minWidth: 48, textAlign: 'center' }}>
                      <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: 15, fontVariantNumeric: 'tabular-nums', color: isReady ? GREEN : isMaking ? GOLD : 'rgba(255,255,255,0.4)' }}>{fmtQueue(entry.queue_number)}</div>
                      <div style={{ fontSize: 9, color: isReady ? GREEN : isMaking ? `${GOLD}aa` : 'rgba(255,255,255,0.2)' }}>{isReady ? 'พร้อมแล้ว' : isMaking ? 'กำลังทำ' : 'รอคิว'}</div>
                    </div>
                    <div style={{ flex: 1, fontSize: 12, color: 'rgba(255,255,255,0.45)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.summary || '—'}</div>
                    {isReady ? (
                      <button onClick={() => onUpdateQueue(entry.order_id, 'collected')}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: `1px solid ${GREEN}55`, backgroundColor: 'transparent', color: GREEN, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        ลูกค้ารับแล้ว
                      </button>
                    ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => onUpdateQueue(entry.order_id, 'making')} disabled={isMaking}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: 'none', backgroundColor: isMaking ? 'rgba(255,255,255,0.03)' : `${GOLD}20`, color: isMaking ? 'rgba(255,255,255,0.12)' : GOLD, fontSize: 12, fontWeight: 700, cursor: isMaking ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                        {isMaking ? 'กำลังทำ' : 'เริ่มทำ'}
                      </button>
                      <button onClick={() => onUpdateQueue(entry.order_id, 'ready')}
                        style={{ height: 36, padding: '0 12px', borderRadius: 8, border: 'none', backgroundColor: 'rgba(76,186,127,0.12)', color: GREEN, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                        พร้อม ✓
                      </button>
                    </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Today's orders section */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)' }}>ออเดอร์วันนี้</span>
            {todayCount > 0 && <span style={{ fontSize: 12, color: GREEN, fontWeight: 700 }}>{todayCount} รายการ · {fmtLak(todayTotal)}</span>}
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {todayOrders.length === 0 ? (
              <div style={{ padding: '16px', fontSize: 13, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>ยังไม่มีออเดอร์วันนี้</div>
            ) : (
              todayOrders.map(order => {
                const isVoid = order.status === 'void'
                const payIcon = PAY_METHODS.find(m => m.value === order.payment_method)?.icon ?? '—'
                const summary = order.items.map(i => `${i.qty}× ${i.name}${i.note ? ` (${i.note})` : ''}`).join(', ')
                return (
                  <div key={order.id} style={{ padding: '8px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)', opacity: isVoid ? 0.4 : 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 13, color: isVoid ? 'rgba(255,255,255,0.2)' : GOLD, minWidth: 40, fontVariantNumeric: 'tabular-nums' }}>{fmtQueue(order.queue_number)}</span>
                      <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', minWidth: 36 }}>{fmtTime(order.created_at_vt)}</span>
                      {order.status === 'test' && <span title="บิลทดสอบ: ไม่นับยอดขาย ไม่ตัดสต็อก" style={{ fontSize: 9, fontWeight: 700, color: '#f59e0b', border: '1px solid rgba(245,158,11,0.5)', borderRadius: 4, padding: '0 4px', flexShrink: 0 }}>TEST</span>}
                      <span style={{ flex: 1 }} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: isVoid ? 'rgba(255,255,255,0.2)' : '#fff', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtLak(order.total_lak)}</span>
                      <span style={{ fontSize: 14, flexShrink: 0 }}>{payIcon}</span>
                      {isVoid ? (
                        <span style={{ fontSize: 10, color: RED, fontWeight: 700 }}>VOID</span>
                      ) : (
                        <>
                          <ReprintButton order={order} onReprint={onReprint} onError={msg => setReprintErr(m => ({ ...m, [order.id]: msg }))} />
                          <VoidRow order={order} shopId={shopId} onVoided={onVoided} />
                        </>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: isVoid ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.6)', marginTop: 2, paddingLeft: 46, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{summary}</div>
                    {!isVoid && reprintErr[order.id] && (
                      <div role="alert" style={{ fontSize: 12, color: '#ff6b6b', marginTop: 4, paddingLeft: 46, lineHeight: 1.4 }}>พิมพ์ไม่สำเร็จ: {reprintErr[order.id]}</div>
                    )}
                    {isVoid && order.void_reason && (
                      <div style={{ fontSize: 10, color: 'rgba(255,80,80,0.45)', marginTop: 2, paddingLeft: 46 }}>{order.void_reason}</div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </>
  )
}
