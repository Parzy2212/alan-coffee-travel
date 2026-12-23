'use client'

// Classic look of the device settings. State and actions are in useDeviceSettings, shared with the new look.
import React, { useState, useRef } from 'react'
import type { ReceiptLang } from '@/lib/receipt-print'
import { say } from '@/lib/pos-i18n'
import { isDirect } from '@/lib/print/printers'
import { useDeviceSettings, type SettingsProps } from '@/components/pos/terminal/useDeviceSettings'
import { PrinterChoice } from '@/components/pos/print/PrinterChoice'
import { GOLD, GREEN, BLACK } from '@/components/pos/terminal/helpers'

export function SettingsPopup({ onClose, shop }: SettingsProps) {
  const d = useDeviceSettings({ onClose, shop })
  const { paperWidth, setPaperWidth, autoPrint, setAutoPrint, look, setLook, method, setMethod, legacyPrinter, busy, testMsg, lastPrint, save } = d
  const [showPreview, setShowPreview] = useState(false)
  const [previewLang, setPreviewLang] = useState<ReceiptLang>('th')
  const overlayRef = useRef<HTMLDivElement>(null)

  const sectionLabel: React.CSSProperties = {
    fontSize: 11, color: GOLD, letterSpacing: '1.5px', textTransform: 'uppercase',
    marginBottom: 10, fontWeight: 600,
  }

  return (
    <div ref={overlayRef} onClick={e => { if (e.target === overlayRef.current) onClose() }} style={{
      position: 'fixed', inset: 0, zIndex: 200,
      backgroundColor: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        backgroundColor: '#181818', border: `1px solid ${GOLD}44`,
        borderRadius: 14, width: 420, maxWidth: '100%', maxHeight: '85dvh', display: 'flex', flexDirection: 'column',
      }}>
        {/* Header */}
        <div style={{ padding: '18px 24px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)', flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>⚙️ ตั้งค่าเครื่องนี้</div>
          <button onClick={onClose} aria-label="ปิด" style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)', fontSize: 20, cursor: 'pointer' }}>×</button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>

          {/* Shop info lives in ตั้งค่าร้าน */}
          <div style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${GOLD}33`, backgroundColor: `${GOLD}0d`, fontSize: 12, color: 'rgba(255,255,255,0.7)', lineHeight: 1.6 }}>
            ชื่อร้าน ที่อยู่ เบอร์โทร ข้อความท้ายใบเสร็จ รูปแบบใบเสร็จ VAT อัตราแลกเปลี่ยน และการรับเงิน ตั้งที่เดียวในหน้า ตั้งค่าร้าน (ใช้กับทุกเครื่อง)
            <div style={{ marginTop: 6 }}>
              <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontWeight: 700, textDecoration: 'none' }}>⚙️ ไปหน้าตั้งค่าร้าน →</a>
            </div>
          </div>

          {/* Look of the POS on this device */}
          <div>
            <div style={sectionLabel}>หน้าตา POS (เครื่องนี้)</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {([['classic', 'แบบเดิม'], ['new', 'แบบใหม่ (ทดลอง)']] as const).map(([value, label]) => (
                <button key={value} onClick={() => setLook(value)} aria-pressed={look === value} style={{
                  flex: 1, minHeight: 44, borderRadius: 7, cursor: 'pointer', fontSize: 13, fontWeight: look === value ? 700 : 400,
                  border: `1px solid ${look === value ? GOLD : 'rgba(255,255,255,0.1)'}`,
                  backgroundColor: look === value ? `${GOLD}18` : 'transparent',
                  color: look === value ? GOLD : 'rgba(255,255,255,0.6)',
                }}>{label}</button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 6 }}>กด บันทึก แล้วเปลี่ยนทันที บิลในตะกร้าไม่หาย</div>
          </div>

          {/* Printer */}
          <div>
            <div style={sectionLabel}>เครื่องพิมพ์ใบเสร็จ (เครื่องนี้)</div>
            <div style={{ marginBottom: 14 }}>
              <PrinterChoice lang="th" dark method={method} onMethod={setMethod} />
            </div>
            {legacyPrinter && (
              <div role="alert" style={{ marginBottom: 12, padding: '8px 10px', borderRadius: 7, border: '1px solid rgba(245,158,11,0.35)', backgroundColor: 'rgba(245,158,11,0.08)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5 }}>
                เครื่องนี้ยังตั้งวิธีพิมพ์แบบเก่า (Print Server / IP) ไว้ — กด บันทึก เพื่อเปลี่ยนเป็นพิมพ์ผ่านไดร์เวอร์ Windows
              </div>
            )}

            {/* Auto print */}
            <div style={{ marginBottom: 14 }}>
              <button role="switch" aria-checked={autoPrint} onClick={() => setAutoPrint(v => !v)} style={{
                width: '100%', padding: '10px 14px', borderRadius: 8, cursor: 'pointer', textAlign: 'left',
                border: `1px solid ${autoPrint ? GOLD : 'rgba(255,255,255,0.1)'}`,
                backgroundColor: autoPrint ? `${GOLD}14` : 'transparent',
                color: autoPrint ? GOLD : 'rgba(255,255,255,0.45)',
                fontSize: 13, fontWeight: autoPrint ? 700 : 400, display: 'flex', justifyContent: 'space-between',
              }}>
                <span>{autoPrint ? '✓ ' : '○ '}พิมพ์อัตโนมัติ (ใบเสร็จหลังรับเงิน + ใบสรุปปิดกะ)</span>
                <span style={{ fontSize: 11, opacity: 0.6, fontWeight: 400 }}>{autoPrint ? 'เปิดอยู่' : 'ปิดอยู่'}</span>
              </button>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 4 }}>
                ยังไม่ได้ต่อเครื่องพิมพ์ ให้ปิดไว้ · ปิดอยู่ก็พิมพ์ได้จาก &quot;คิว &amp; ออเดอร์&quot; → 🖨 และปุ่มพิมพ์ใบสรุปตอนปิดกะ
              </div>
            </div>

            {/* Paper size */}
            {!isDirect(method) && <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginBottom: 6 }}>ขนาดกระดาษ</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['58', '80'] as const).map(w => (
                  <button key={w} onClick={() => setPaperWidth(w)} style={{
                    flex: 1, padding: '7px 0', borderRadius: 7, cursor: 'pointer',
                    fontSize: 12, fontWeight: paperWidth === w ? 700 : 400,
                    border: `1px solid ${paperWidth === w ? GOLD : 'rgba(255,255,255,0.1)'}`,
                    backgroundColor: paperWidth === w ? `${GOLD}18` : 'transparent',
                    color: paperWidth === w ? GOLD : 'rgba(255,255,255,0.45)',
                  }}>📄 {w}mm</button>
                ))}
              </div>
            </div>}

            {/* Test print */}
            <button onClick={() => void d.test()} disabled={busy} style={{
              width: '100%', padding: '8px 0', borderRadius: 7, marginBottom: 8,
              border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD,
              fontSize: 12, fontWeight: 700, cursor: busy ? 'wait' : 'pointer',
            }}>
              {busy ? 'กำลังพิมพ์...' : '📄 ทดสอบพิมพ์'}
            </button>

            {testMsg && (
              <div style={{
                marginBottom: 8, padding: '7px 10px', borderRadius: 7,
                backgroundColor: testMsg.ok ? 'rgba(76,186,127,0.1)' : 'rgba(255,107,107,0.1)',
                border: `1px solid ${testMsg.ok ? 'rgba(76,186,127,0.3)' : 'rgba(255,107,107,0.3)'}`,
                fontSize: 12, fontWeight: 600, color: testMsg.ok ? GREEN : '#ff6b6b', lineHeight: 1.4,
              }}>
                {testMsg.ok ? '' : '✗ '}{say(testMsg.word, 'th')}
              </div>
            )}

            {lastPrint && (
              <div style={{
                padding: '6px 10px', borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.07)', fontSize: 11, color: 'rgba(255,255,255,0.35)', lineHeight: 1.5,
              }}>
                <span style={{ marginRight: 6 }}>
                  พิมพ์ครั้งล่าสุด:{' '}
                  {(() => { try { return new Date(lastPrint.time).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return lastPrint.time } })()}
                </span>
                <span style={{ fontWeight: 700, color: lastPrint.result === 'success' ? GREEN : '#ff6b6b' }}>
                  {lastPrint.result === 'success' ? '✓ สำเร็จ' : `✗ ${lastPrint.error ?? 'ล้มเหลว'}`}
                </span>
              </div>
            )}
          </div>

          {/* Receipt preview: shop layout (ตั้งค่าร้าน) on this device's paper width */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', lineHeight: 1.5 }}>รูปแบบใบเสร็จตั้งที่ ตั้งค่าร้าน</div>
            <button onClick={() => setShowPreview(true)} style={{
              fontSize: 12, padding: '8px 12px', borderRadius: 6, cursor: 'pointer', whiteSpace: 'nowrap',
              border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD,
            }}>ดูตัวอย่างใบเสร็จ</button>
          </div>

          {/* Preview modal (rendered inside the settings overlay) */}
          {showPreview && (() => {
            const sampleHtml = d.sampleHtml(previewLang)
            return (
              <div onClick={() => setShowPreview(false)} style={{
                position: 'fixed', inset: 0, zIndex: 300,
                backgroundColor: 'rgba(0,0,0,0.85)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
              }}>
                <div onClick={e => e.stopPropagation()} style={{
                  backgroundColor: '#fff', borderRadius: 8, padding: '16px',
                  maxHeight: '80dvh', overflowY: 'auto', maxWidth: 360, width: '100%',
                }}>
                  <div style={{ fontSize: 10, color: '#999', marginBottom: 8, fontFamily: 'monospace' }}>
                    ตัวอย่างใบเสร็จ ({paperWidth}mm, ข้อมูลร้านจาก ตั้งค่าร้าน) — กดพื้นหลังเพื่อปิด
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                    {(['en', 'th', 'lo'] as const).map(l => (
                      <button key={l} onClick={() => setPreviewLang(l)} style={{
                        fontSize: 11, padding: '3px 10px', borderRadius: 6, cursor: 'pointer',
                        border: '1px solid #ccc', backgroundColor: previewLang === l ? '#111' : '#fff',
                        color: previewLang === l ? '#fff' : '#333',
                      }}>{l === 'en' ? 'EN' : l === 'th' ? 'ไทย' : 'ລາວ'}</button>
                    ))}
                  </div>
                  <div style={{ overflowX: 'auto' }} dangerouslySetInnerHTML={{ __html: sampleHtml }} />
                </div>
              </div>
            )
          })()}

        </div>

        {/* Footer */}
        <div style={{ padding: '14px 24px', borderTop: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}>
          <button onClick={save} style={{
            width: '100%', padding: '12px 0', borderRadius: 8, border: 'none',
            backgroundColor: GOLD, color: BLACK, fontWeight: 800, fontSize: 14,
            cursor: 'pointer', fontFamily: 'var(--font-heading)',
          }}>บันทึก</button>
        </div>
      </div>
    </div>
  )
}
