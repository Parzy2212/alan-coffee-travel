'use client'

import { useState } from 'react'
import { type CurrencyCode } from '@/lib/currency'
import { CARD, CTL, LINE, MAIN, TEXT, tint } from '@/lib/site-colors'

const SEC = 'var(--site-sec)'

const CURRENCIES: { code: CurrencyCode; name: string; symbol: string }[] = [
  { code: 'USD', name: 'US Dollar',    symbol: '$'  },
  { code: 'THB', name: 'Thai Baht',    symbol: '฿'  },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥'  },
]

// Controlled: the values live in ตั้งค่าร้าน and are saved with its "บันทึกทั้งหมด" button.
export function CurrencySection({ rates, display, onRates, onDisplay }: {
  rates: Record<CurrencyCode, number>
  display: CurrencyCode[]
  onRates: (r: Record<CurrencyCode, number>) => void
  onDisplay: (d: CurrencyCode[]) => void
}) {
  // What is being typed, so an empty or half-typed number ("0.") is not replaced mid-edit
  const [typing, setTyping] = useState<{ code: CurrencyCode; text: string } | null>(null)

  function toggleDisplay(code: CurrencyCode) {
    onDisplay(display.includes(code) ? display.filter(c => c !== code) : [...display, code])
  }

  return (
    <div className="currency-section" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <div style={{ fontSize: 11, color: SEC, marginBottom: 12 }}>อัตราแลกเปลี่ยน (กี่กีบ ต่อ 1 หน่วย)</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {CURRENCIES.map(c => (
            <div key={c.code} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', backgroundColor: CARD, borderRadius: 12, border: `1px solid ${LINE}` }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>{c.symbol} {c.code}</div>
                <div style={{ fontSize: 11, color: SEC }}>{c.name}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="number" min="0" step="any" inputMode="decimal"
                  aria-label={`อัตรา ${c.code} เป็นกีบ`}
                  value={typing?.code === c.code ? typing.text : rates[c.code] || ''}
                  onFocus={() => setTyping({ code: c.code, text: String(rates[c.code] || '') })}
                  onBlur={() => setTyping(null)}
                  onChange={e => {
                    setTyping({ code: c.code, text: e.target.value })
                    const n = parseFloat(e.target.value)
                    if (n > 0) onRates({ ...rates, [c.code]: n })
                  }}
                  style={{
                    width: 100, padding: '6px 10px', borderRadius: 8,
                    border: `1px solid ${CTL}`, backgroundColor: CARD,
                    color: TEXT, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', textAlign: 'right',
                  }}
                />
                <span style={{ fontSize: 12, color: SEC }}>LAK</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div style={{ fontSize: 11, color: SEC, marginBottom: 12 }}>แสดงในหน้าขาย</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
          {CURRENCIES.map(c => (
            <button key={c.code} onClick={() => toggleDisplay(c.code)} style={{
              padding: '8px 18px', borderRadius: 8, cursor: 'pointer',
              border: `1px solid ${display.includes(c.code) ? MAIN : CTL}`,
              backgroundColor: display.includes(c.code) ? tint(MAIN, 10) : 'transparent',
              color: display.includes(c.code) ? MAIN : SEC,
              fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
            }}>
              {c.symbol} {c.code}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 11, color: SEC, marginTop: 8 }}>แสดงใต้ยอดรวมในหน้าขายเป็นราคาอ้างอิง (เช่น $12.50  ·  ฿450) ไม่เลือกเลย = ไม่แสดง</div>
      </div>

      <style>{`
        .currency-section input:focus-visible {
          outline: 2px solid ${MAIN};
          outline-offset: 2px;
        }
      `}</style>
    </div>
  )
}
