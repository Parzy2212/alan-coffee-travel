'use client'

// Classic look of the stuck bills. State and actions are in useStuckBills, shared with the new look.

import { useEffect } from 'react'
import { say, t } from '@/lib/pos-i18n'
import { reasonWord, useStuckBills, type StuckArgs, type StuckSummary } from '@/components/pos/terminal/useStuckBills'

const RED  = '#e05555'
const GOLD = '#c9a84c'

const PAY: Record<string, string> = { cash: 'เงินสด', qr: 'QR', transfer: 'โอนเงิน', split: 'แยกบิล' }

/** The red strip and its window, classic look. */
export function StuckBillsBanner({ shopId }: { shopId: string | null }) {
  const { stuck, open, openList, closeList, removing, askRemove, keep, pin, setPin, note, busy, sendAgain, confirmRemove } = useStuckBills(shopId)

  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') closeList() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [open, closeList])

  if (stuck.length === 0) return null

  const btn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', minHeight: 44 }

  return (
    <>
      <button onClick={openList} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, width: '100%', flexShrink: 0,
        padding: '10px 16px', border: 'none', borderBottom: `1px solid ${RED}`, backgroundColor: '#3a1414',
        color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
      }}>
        มีบิล {stuck.length} ใบยังไม่เข้าระบบ (ขายตอนเน็ตหลุด) — กดที่นี่เพื่อจัดการ
      </button>

      {open && (
        <div data-stuck-bills-dialog role="dialog" aria-modal="true" aria-label="บิลที่ยังไม่เข้าระบบ" style={{ position: 'fixed', inset: 0, zIndex: 1200, backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ backgroundColor: '#141414', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 14, width: '100%', maxWidth: 560, maxHeight: '90dvh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>บิลที่ยังไม่เข้าระบบ ({stuck.length})</div>
              <button onClick={closeList} aria-label="ปิด" style={{ ...btn, border: '1px solid rgba(255,255,255,0.15)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)' }}>ปิด</button>
            </div>
            <div style={{ padding: '14px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', lineHeight: 1.7, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '10px 14px' }}>
                บิลเหล่านี้เก็บเงินลูกค้าแล้ว แต่ยอดยังไม่ขึ้นในรายงาน ทำตามนี้:<br />
                1. กด &ldquo;ส่งอีกครั้ง&rdquo; แล้วรอสักครู่ ถ้าบิลหายจากรายการ แปลว่าเข้าระบบแล้ว จบ<br />
                2. ถ้าบิลยังอยู่ ถ่ายรูปหน้านี้ส่งเจ้าของร้าน<br />
                3. ขายบิลนี้ใหม่ในหน้าขายตามรายการด้านล่าง ไม่ต้องเก็บเงินลูกค้าอีก<br />
                4. ให้ผู้จัดการกด &ldquo;ขายใหม่แล้ว ลบบิลค้างนี้&rdquo; ทันที อย่ากด &ldquo;ส่งอีกครั้ง&rdquo; กับบิลนี้อีก ยอดจะซ้ำ
              </div>
              {note && <div role="alert" style={{ color: '#ffd28a', fontSize: 13 }}>{say(note, 'th')}</div>}

              {stuck.map(o => {
                const args = ((o.payload.args ?? o.payload) as StuckArgs) || {}
                const sum = (o.payload.summary ?? {}) as StuckSummary
                const oldFormat = o.payload.fn !== 'checkout_order'
                const extra = [
                  args.p_table_number && `โต๊ะ ${args.p_table_number}`,
                  args.p_customer_name && `ลูกค้า ${args.p_customer_name}`,
                  args.p_discount_lak ? `ส่วนลด ${args.p_discount_lak.toLocaleString('en-US')}${args.p_discount_reason ? ` (${args.p_discount_reason})` : ''}` : '',
                  args.p_staff_note && `โน้ต: ${args.p_staff_note}`,
                ].filter(Boolean).join(' · ')
                const when = new Date(args.p_created_at ?? o.createdAt).toLocaleString('th-TH', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                return (
                  <div key={o.id} style={{ border: `1px solid ${RED}66`, borderRadius: 10, padding: '12px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', color: '#fff', fontWeight: 700, fontSize: 14 }}>
                      <span>{args.p_queue_number ? `คิว #${args.p_queue_number} · ` : ''}{when}{args.p_is_test || oldFormat ? ' · TEST' : ''}</span>
                      <span>{typeof args.p_expected_total === 'number' ? `${args.p_expected_total.toLocaleString('en-US')} LAK` : ''} {PAY[args.p_payment_method ?? ''] ?? ''}</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', marginTop: 6, lineHeight: 1.6 }}>
                      {sum.items?.length
                        ? sum.items.map((i, n) => <div key={n}>{i.qty} x {i.name || '(ไม่มีชื่อ)'} @ {i.price.toLocaleString('en-US')}{i.note ? ` (${i.note})` : ''}</div>)
                        : <div>{args.p_cart?.length ?? 0} รายการ ({oldFormat ? 'บิลทดสอบเก่า ไม่ใช่ยอดขายจริง ผู้จัดการลบได้เลย' : 'ไม่มีรายละเอียดเมนูเก็บไว้'})</div>}
                      {extra && <div>{extra}</div>}
                      {typeof sum.received === 'number' && <div>รับเงินมา {sum.received.toLocaleString('en-US')} LAK</div>}
                    </div>
                    <div style={{ fontSize: 12, color: '#ff9a9a', marginTop: 6 }}>สาเหตุ: {t(reasonWord(o.rejected ?? ''), 'th')} {o.rejected ? <span style={{ color: 'rgba(255,255,255,0.4)' }}>({o.rejected})</span> : null}</div>

                    {removing === o.id ? (
                      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <input type="password" inputMode="numeric" maxLength={4} autoFocus value={pin} aria-label="PIN ผู้จัดการ" placeholder="PIN ผู้จัดการ"
                          onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          onKeyDown={e => { if (e.key === 'Enter') void confirmRemove(o.id) }}
                          style={{ width: 150, padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.2)', backgroundColor: '#0c0c0c', color: '#fff', fontSize: 15, minHeight: 44 }} />
                        <button onClick={() => void confirmRemove(o.id)} disabled={busy} style={{ ...btn, border: 'none', backgroundColor: RED, color: '#fff', opacity: busy ? 0.6 : 1 }}>{busy ? 'กำลังตรวจ...' : 'ลบบิลค้างนี้'}</button>
                        <button onClick={keep} style={{ ...btn, border: '1px solid rgba(255,255,255,0.15)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)' }}>ยกเลิก</button>
                      </div>
                    ) : (
                      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button onClick={() => void sendAgain(o.id)} style={{ ...btn, border: `1px solid ${GOLD}`, backgroundColor: `${GOLD}1a`, color: GOLD }}>ส่งอีกครั้ง</button>
                        <button onClick={() => askRemove(o.id)} style={{ ...btn, border: `1px solid ${RED}88`, backgroundColor: 'transparent', color: '#ff9a9a' }}>ขายใหม่แล้ว ลบบิลค้างนี้</button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
