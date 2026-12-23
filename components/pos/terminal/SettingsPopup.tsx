'use client'

import React, { useState, useRef } from 'react'
import { isAutoPrintOn, getPrinterName as getSavedPrinterName, getPrinterIp, testPrint as thermalTestPrint, AUTO_PRINT_KEY, setPrinterName as saveServerPrinterName, setPrinterIp, getReceiptDesign } from '@/lib/thermal-printer'
import { type ReceiptLang, buildReceiptHtml } from '@/lib/receipt-print'
import { usePosLook, savePosLook } from '@/components/pos/look/use-pos-look'
import { GOLD, GREEN, BLACK } from '@/components/pos/terminal/helpers'

// Per-device settings only. Shop name, address, phone, receipt footer, VAT and payment details
// come from ตั้งค่าร้าน (site_settings), one source for every device.
const RETIRED_DEVICE_KEYS = [
  'receipt_shop_name', 'receipt_footer_text', 'receipt_phone', 'receipt_address',
  'receipt_show_qr', 'receipt_show_vat', 'pos_currency',
  'pos_https_banner_dismissed', 'pos_always_use_http', 'pos_usb_printer', 'receipt_staff_name',
]

export function SettingsPopup({ onClose, shop }: {
  onClose: () => void
  shop: { shopName: string; footerText: string; phone: string; address: string }
}) {
  const ls = (k: string, fallback = '') => { try { return localStorage.getItem(k) ?? fallback } catch { return fallback } }
  const { shopName, footerText, phone, address } = shop

  const [paperWidth, setPaperWidth] = useState<'58' | '80'>(() => ls('pos_paper_width', '80') === '80' ? '80' : '58')
  const [autoPrint,  setAutoPrint]  = useState(isAutoPrintOn)
  const savedLook = usePosLook()
  const [look, setLook] = useState(savedLook)

  const [showPreview,    setShowPreview]    = useState(false)
  const [previewLang,    setPreviewLang]    = useState<ReceiptLang>('th')

  // The retired print-server / network-printer method; saving switches this device to the Windows driver
  const [legacyPrinter] = useState(() => !!(getSavedPrinterName() || getPrinterIp()))

  const [printerBusy,  setPrinterBusy]  = useState(false)
  const [testPrintMsg, setTestPrintMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [lastPrintInfo] = useState<{ time: string; result: 'success' | 'error'; error?: string } | null>(() => {
    try { const s = ls('pos_last_print_info'); return s ? JSON.parse(s) : null } catch { return null }
  })
  const overlayRef = useRef<HTMLDivElement>(null)

  async function handleTestPrint() {
    if (legacyPrinter) {
      setTestPrintMsg({ text: 'กด บันทึก ก่อน (เปลี่ยนเป็นพิมพ์ผ่าน Windows) แล้วทดสอบพิมพ์อีกครั้ง', ok: false })
      return
    }
    setPrinterBusy(true)
    setTestPrintMsg(null)
    try {
      await thermalTestPrint(shopName || 'ALAN COFFEE & TRAVEL', footerText || 'Thank you for visiting')
      setTestPrintMsg({ text: 'ส่งงานพิมพ์แล้ว ✓', ok: true })
    } catch (e) {
      console.error('[POS] Test print failed:', e)
      setTestPrintMsg({ text: `ล้มเหลว: ${e instanceof Error ? e.message : String(e)}`, ok: false })
    }
    setPrinterBusy(false)
    setTimeout(() => setTestPrintMsg(null), 6000)
  }

  function save() {
    try {
      localStorage.setItem('pos_paper_width', paperWidth)
      localStorage.setItem(AUTO_PRINT_KEY,    String(autoPrint))
      savePosLook(look)
      saveServerPrinterName('')
      setPrinterIp('')
      RETIRED_DEVICE_KEYS.forEach(k => localStorage.removeItem(k))
    } catch { /* ignore */ }
    onClose()
  }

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
            <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.55)', marginBottom: 12 }}>
              🖨 พิมพ์ผ่านไดร์เวอร์ Windows — เปิด POS จากไอคอน Alan POS เพื่อพิมพ์ทันที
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
            <div style={{ marginBottom: 12 }}>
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
            </div>

            {/* Test print */}
            <button onClick={handleTestPrint} disabled={printerBusy} style={{
              width: '100%', padding: '8px 0', borderRadius: 7, marginBottom: 8,
              border: `1px solid ${GOLD}55`, backgroundColor: `${GOLD}14`, color: GOLD,
              fontSize: 12, fontWeight: 700, cursor: printerBusy ? 'wait' : 'pointer',
            }}>
              {printerBusy ? 'กำลังพิมพ์...' : '📄 ทดสอบพิมพ์'}
            </button>

            {testPrintMsg && (
              <div style={{
                marginBottom: 8, padding: '7px 10px', borderRadius: 7,
                backgroundColor: testPrintMsg.ok ? 'rgba(76,186,127,0.1)' : 'rgba(255,107,107,0.1)',
                border: `1px solid ${testPrintMsg.ok ? 'rgba(76,186,127,0.3)' : 'rgba(255,107,107,0.3)'}`,
                fontSize: 12, fontWeight: 600, color: testPrintMsg.ok ? GREEN : '#ff6b6b', lineHeight: 1.4,
              }}>
                {testPrintMsg.ok ? '' : '✗ '}{testPrintMsg.text}
              </div>
            )}

            {lastPrintInfo && (
              <div style={{
                padding: '6px 10px', borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.07)', fontSize: 11, color: 'rgba(255,255,255,0.35)', lineHeight: 1.5,
              }}>
                <span style={{ marginRight: 6 }}>
                  พิมพ์ครั้งล่าสุด:{' '}
                  {(() => { try { return new Date(lastPrintInfo.time).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return lastPrintInfo.time } })()}
                </span>
                <span style={{ fontWeight: 700, color: lastPrintInfo.result === 'success' ? GREEN : '#ff6b6b' }}>
                  {lastPrintInfo.result === 'success' ? '✓ สำเร็จ' : `✗ ${lastPrintInfo.error ?? 'ล้มเหลว'}`}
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
            const design = getReceiptDesign()
            const sampleHtml = buildReceiptHtml({
              shopName: shopName || 'ALAN COFFEE & TRAVEL',
              queue: 42, receipt: '042',
              table: 'A1', customer: 'ลูกค้าทดสอบ', staffName: 'Owner',
              cartSnapshot: [
                { qty: 2, recipe: { product_name: 'Lao Coffee', price_lak: 25000 }, customization: 'หวานน้อย · เย็น' },
                { qty: 1, recipe: { product_name: 'Matcha Latte', price_lak: 35000 }, customization: '' },
              ],
              subtotal: 85000, discountAmt: 0, discountReason: '', finalTotal: 85000,
              method: 'cash', received: 100000, change: 15000, vatPct: 0,
              footerText: footerText || 'Thank you for visiting',
              phone: phone || '', address: address || '',
            }, previewLang, design, paperWidth === '58' ? 58 : 80)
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
