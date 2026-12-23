'use client'

import { useState, useRef } from 'react'
import { GOLD, popupInput, RED, BLACK } from '@/components/pos/terminal/helpers'

export function HoldModal({ onConfirm, onClose, saving, error }: {
  onConfirm: (tableName: string, customerName: string) => void
  onClose: () => void
  saving: boolean
  error: string | null
}) {
  const [tableName,    setTableName]    = useState('')
  const [customerName, setCustomerName] = useState('')
  const overlayRef = useRef<HTMLDivElement>(null)

  return (
    <div ref={overlayRef} onClick={e => { if (e.target === overlayRef.current) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 150, backgroundColor: 'rgba(0,0,0,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ backgroundColor: '#1a1a1a', border: `1px solid ${GOLD}44`, borderRadius: 14,
        padding: 28, width: 340, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>พักออเดอร์</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', marginTop: 2 }}>ออเดอร์จะถูกบันทึกไว้ 4 ชั่วโมง</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 22, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>หมายเลขโต๊ะ</div>
            <input value={tableName} onChange={e => setTableName(e.target.value)}
              placeholder="เช่น A1, B2" style={popupInput} autoFocus />
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>ชื่อลูกค้า</div>
            <input value={customerName} onChange={e => setCustomerName(e.target.value)}
              placeholder="(ไม่บังคับ)" style={popupInput} />
          </div>
        </div>
        {!tableName.trim() && !customerName.trim() && (
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', textAlign: 'center' }}>
            กรอกโต๊ะหรือชื่อลูกค้าอย่างน้อย 1 อย่าง
          </div>
        )}
        {error && <div role="alert" style={{ fontSize: 13, color: RED, lineHeight: 1.5 }}>{error}</div>}
        <button
          onClick={() => { if (!saving && (tableName.trim() || customerName.trim())) onConfirm(tableName.trim(), customerName.trim()) }}
          disabled={saving || (!tableName.trim() && !customerName.trim())}
          style={{ padding: '13px 0', borderRadius: 10, border: 'none',
            backgroundColor: (tableName.trim() || customerName.trim()) ? GOLD : 'rgba(255,255,255,0.08)',
            color: (tableName.trim() || customerName.trim()) ? BLACK : 'rgba(255,255,255,0.2)',
            fontWeight: 800, fontSize: 15, cursor: (tableName.trim() || customerName.trim()) ? 'pointer' : 'not-allowed',
            fontFamily: 'var(--font-heading)' }}>
          {saving ? 'กำลังบันทึก...' : 'พักออเดอร์'}
        </button>
      </div>
    </div>
  )
}
