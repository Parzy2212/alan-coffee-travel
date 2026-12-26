'use client'

import { useEffect, useState, useCallback } from 'react'
import {
  BarChart, Bar, Cell,
  XAxis, Tooltip, ResponsiveContainer,
} from 'recharts'
import { supabase } from '@/lib/supabase'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { MoneyInput } from '@/components/MoneyInput'
import {
  GOLD, BLACK, CARD, CARD2, BORDER, RED, GREEN, ORANGE,
  Category, RecipeFull, RecipeFullEdit, DaySale,
  inputStyle, btnStyle, btnStyleSm,
  Badge, Toast, type Notice, LoadingSpinner,
  fmtLAK, fmtK, knownCost,
  ALLERGENS, toEdit, emptyEdit,
  LoadError,
} from '@/components/cafe/shared'
import { useShop } from '@/lib/use-shop'
import { asksDrinkOptions } from '@/lib/menu-kind'
import { BAD_PICTURE_TH, BadPicture, cleanPicture } from '@/lib/clean-picture'
import { ExtraShotSettings, VariantPriceLine, VariantPricesEditor, priceInMenuFormLocked, type MenuVariantRow } from '@/components/cafe/MenuVariants'
import type { MenuCostRow } from '@/components/cafe/RecipeCostTab'
void BLACK

// ─── CSV download helper ──────────────────────────────────────────────────────

function csvCell(v: unknown): string {
  const s = String(v ?? '')
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
}

function downloadCsv(rows: string[][], filename: string) {
  const content = rows.map(r => r.map(csvCell).join(',')).join('\n')
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

// ─── AllergenToggle ───────────────────────────────────────────────────────────

function AllergenToggle({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) {
  const toggle = (a: string) => onChange(selected.includes(a) ? selected.filter(x => x !== a) : [...selected, a])
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {ALLERGENS.map(a => {
        const on = selected.includes(a)
        return (
          <button key={a} onClick={() => toggle(a)} type="button" style={{
            padding: '6px 14px', borderRadius: 20,
            border: `1px solid ${on ? ORANGE : 'rgba(255,255,255,0.12)'}`,
            backgroundColor: on ? ORANGE + '22' : 'transparent',
            color: on ? ORANGE : 'rgba(255,255,255,0.55)',
            fontSize: 13, cursor: 'pointer', transition: 'all .15s',
          }}>{a}</button>
        )
      })}
    </div>
  )
}

// ─── Toggle Switch ────────────────────────────────────────────────────────────

function Toggle({ on, onChange, label, icon }: { on: boolean; onChange: (v: boolean) => void; label: string; icon?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }} onClick={() => onChange(!on)}>
      <div style={{
        width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer', position: 'relative',
        backgroundColor: on ? GOLD : 'rgba(255,255,255,0.1)', transition: 'background .2s', flexShrink: 0,
      }}>
        <div style={{
          position: 'absolute', top: 3, left: on ? 23 : 3, width: 18, height: 18,
          borderRadius: 9, backgroundColor: '#fff', transition: 'left .2s',
        }} />
      </div>
      {icon && <span style={{ fontSize: 16 }}>{icon}</span>}
      <span style={{ fontSize: 14, color: on ? GOLD : 'rgba(255,255,255,0.55)' }}>{label}</span>
    </div>
  )
}

// cost and margin of each active price, from get_menu_costs (075); null = cost unknown
function costSummary(costs: MenuCostRow[]) {
  return costs.filter(c => c.is_active)
    .sort((a, b) => (a.kind === 'iced' ? 1 : 0) - (b.kind === 'iced' ? 1 : 0))
    .map(c => {
      const cost = knownCost(c)
      const price = Number(c.price_lak)
      return { key: c.variant_id, label: c.kind === 'hot' ? 'ร้อน ' : c.kind === 'iced' ? 'เย็น ' : '',
        cost, margin: cost != null && price > 0 ? Math.round(((price - cost) / price) * 100) : null }
    })
}
const marginColorOf = (m: number | null) => m === null ? 'rgba(255,255,255,0.55)' : m >= 60 ? GREEN : m >= 40 ? GOLD : RED

// ─── MenuWizard ───────────────────────────────────────────────────────────────

// null = saved, else what went wrong
async function saveAsksOptions(id: string, asks: boolean): Promise<string | null> {
  const { data, error } = await authClient.from('recipes').update({ requires_customization: asks }).eq('id', id).select('id')
  return error ? dbErrorText(error) : data?.length ? null : 'แก้ได้เฉพาะบัญชีเจ้าของร้าน'
}

function MenuWizard({
  data, onChange, categories, saving, onSave, onCancel, costPerCup, onSwitchToRecipeCost, priceLocked,
}: {
  data: RecipeFullEdit
  onChange: React.Dispatch<React.SetStateAction<RecipeFullEdit>>
  categories: Category[]
  saving: boolean
  onSave: () => void
  onCancel: () => void
  costPerCup?: number
  onSwitchToRecipeCost?: (menuId: string) => void
  priceLocked?: boolean
}) {
  const [step,           setStep]          = useState(1)
  const [showAltNames,   setShowAltNames]  = useState(!!(data.product_name || data.product_name_lo))
  const [uploading,      setUploading]     = useState(false)
  const [toastMsg,       setToastMsg]      = useState<Notice | null>(null)

  const showToast = (text: string) => { setToastMsg({ ok: false, text }); setTimeout(() => setToastMsg(null), 3000) }
  const set = (k: keyof RecipeFullEdit) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      const { value } = e.target
      onChange(d => ({ ...d, [k]: value }))
    }

  const price         = parseFloat(data.price_str) || 0
  const effectiveCost = costPerCup ?? 0
  const margin        = price > 0 && effectiveCost > 0
    ? Math.round(((price - effectiveCost) / price) * 100) : null
  const marginColor   = margin === null ? 'rgba(255,255,255,0.55)'
    : margin >= 60 ? GREEN : margin >= 40 ? ORANGE : RED
  const suggested = effectiveCost > 0 ? {
    lo: Math.round(effectiveCost / 0.5 / 1000) * 1000,
    hi: Math.round(effectiveCost / 0.3 / 1000) * 1000,
  } : null

  function goNext() {
    if (step === 1 && !data.product_name_th.trim() && !data.product_name.trim()) {
      showToast('กรุณาระบุชื่อเมนูก่อน'); return
    }
    setStep(s => Math.min(s + 1, 3))
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return
    setUploading(true)
    try {
      const { blob, ext } = await cleanPicture(file)
      const { data: up, error } = await authClient.storage.from('menu-images').upload(`recipes/${Date.now()}.${ext}`, blob, { upsert: true, contentType: blob.type })
      if (error) throw error
      const { data: url } = authClient.storage.from('menu-images').getPublicUrl(up.path)
      onChange(d => ({ ...d, image_url: url.publicUrl }))
    } catch (err) {
      showToast(err instanceof BadPicture ? BAD_PICTURE_TH : 'อัปโหลดรูปไม่ได้: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const stepLabels = ['ข้อมูลหลัก', 'ราคาและต้นทุน', 'รายละเอียด']

  const cardStyle: React.CSSProperties = {
    backgroundColor: CARD2, borderRadius: 12, padding: '18px 20px', border: `1px solid ${BORDER}`,
  }
  const sectionLabel: React.CSSProperties = {
    fontSize: 11, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase', marginBottom: 12,
  }

  return (
    <div style={{ backgroundColor: '#0d0d0d', border: `1px solid ${GOLD}33`, borderRadius: 16, overflow: 'hidden' }}>

      {/* ── Progress indicator ── */}
      <div style={{ padding: '18px 24px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
        {[1, 2, 3].map(s => (
          <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: s < step ? 'pointer' : 'default' }}
            onClick={() => s < step && setStep(s)}>
            <div style={{
              width: s === step ? 28 : 22, height: 8, borderRadius: 4,
              backgroundColor: s === step ? GOLD : s < step ? GOLD + '66' : 'rgba(255,255,255,0.1)',
              transition: 'all .2s',
            }} />
          </div>
        ))}
        <span style={{ fontSize: 12, color: GOLD, fontWeight: 700, marginLeft: 4 }}>
          {stepLabels[step - 1]}
        </span>
        <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginLeft: 2 }}>
          ({step}/3)
        </span>
      </div>

      {/* ── Step content ── */}
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {toastMsg && <Toast msg={toastMsg} />}

        {/* ════════ STEP 1: Basic Info ════════ */}
        {step === 1 && (
          <>
            {/* Primary name — Thai */}
            <div style={cardStyle}>
              <div style={sectionLabel}>ชื่อเมนู *</div>
              <input aria-label="ชื่อเมนูภาษาไทย"
                value={data.product_name_th}
                onChange={set('product_name_th')}
                style={{ ...inputStyle, fontSize: 20, height: 56, fontWeight: 700 }}
                placeholder="เช่น กาแฟลาเต้..."
                autoFocus
              />
              {/* Collapsed alt names */}
              <button
                type="button"
                onClick={() => setShowAltNames(v => !v)}
                style={{ marginTop: 10, background: 'none', border: 'none', color: GOLD, cursor: 'pointer', fontSize: 12, padding: 0, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                {showAltNames ? '▼' : '▶'} ชื่อภาษาอื่น (EN / LO)
              </button>
              {showAltNames && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 6 }}>ชื่อภาษาอังกฤษ</div>
                    <input aria-label="ชื่อเมนูภาษาอังกฤษ" value={data.product_name} onChange={set('product_name')} style={inputStyle} placeholder="Latte" />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 6 }}>ชื่อภาษาลาว</div>
                    <input aria-label="ชื่อเมนูภาษาลาว" value={data.product_name_lo} onChange={set('product_name_lo')} style={inputStyle} placeholder="ລາເຕ..." />
                  </div>
                </div>
              )}
            </div>

            {/* Category grid */}
            <div style={cardStyle}>
              <div style={sectionLabel}>หมวดหมู่</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" onClick={() => onChange(d => ({ ...d, category_id: '' }))} style={{
                  padding: '8px 18px', borderRadius: 20, fontSize: 13, cursor: 'pointer', transition: 'all .15s',
                  border: `1px solid ${!data.category_id ? GOLD : 'rgba(255,255,255,0.14)'}`,
                  backgroundColor: !data.category_id ? GOLD + '22' : 'transparent',
                  color: !data.category_id ? GOLD : 'rgba(255,255,255,0.55)',
                }}>ไม่ระบุ</button>
                {categories.map(c => {
                  const sel = data.category_id === c.id
                  return (
                    <button key={c.id} type="button" onClick={() => onChange(d => ({ ...d, category_id: c.id }))} style={{
                      padding: '8px 18px', borderRadius: 20, fontSize: 13, cursor: 'pointer', transition: 'all .15s',
                      border: `1px solid ${sel ? GOLD : 'rgba(255,255,255,0.14)'}`,
                      backgroundColor: sel ? GOLD + '22' : 'transparent',
                      color: sel ? GOLD : 'rgba(255,255,255,0.55)',
                    }}>
                      {c.name_th || c.name}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* What the POS does when this item is tapped */}
            <div style={cardStyle}>
              <div style={{ fontSize: 14, color: '#fff', marginBottom: 12 }}>ตอนขาย พอแตะเมนูนี้</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {([[true, 'เครื่องดื่ม: ถามร้อนหรือเย็น และความหวาน'], [false, 'อาหาร ขนม: ลงบิลเลย ไม่ถาม']] as const).map(([asks, label]) => {
                  const on = (data.asks_options ?? asksDrinkOptions(data.category_id, categories)) === asks
                  return (
                    <button key={label} type="button" aria-pressed={on} onClick={() => onChange(d => ({ ...d, asks_options: asks }))} style={{
                      flex: '1 1 220px', minHeight: 48, padding: '8px 14px', borderRadius: 10, fontSize: 14, cursor: 'pointer',
                      border: `1px solid ${on ? GOLD : 'rgba(255,255,255,0.4)'}`,
                      backgroundColor: on ? GOLD + '22' : 'transparent',
                      color: on ? GOLD : '#fff',
                    }}>{label}</button>
                  )
                })}
              </div>
            </div>

            {/* Photo upload */}
            <div style={cardStyle}>
              <div style={sectionLabel}>รูปภาพเมนู</div>
              <label style={{ display: 'block', cursor: uploading ? 'not-allowed' : 'pointer' }}>
                {data.image_url ? (
                  <div style={{ position: 'relative' }}>
                    <img src={data.image_url} alt="" style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 10, display: 'block' }} />
                    <button
                      type="button"
                      onClick={e => { e.preventDefault(); onChange(d => ({ ...d, image_url: '' })) }}
                      style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.7)', border: 'none', color: '#fff', width: 28, height: 28, borderRadius: 14, cursor: 'pointer', fontSize: 16, lineHeight: 1 }}
                    >✕</button>
                  </div>
                ) : (
                  <div style={{
                    height: 130, border: `2px dashed ${GOLD}33`, borderRadius: 12,
                    backgroundColor: CARD2, display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center', gap: 6,
                  }}>
                    <div style={{ fontSize: 28 }}>📷</div>
                    <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)' }}>
                      {uploading ? 'กำลังอัปโหลด...' : 'อัปโหลดรูปภาพเมนู'}
                    </div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>ลากหรือคลิกเพื่อเลือก</div>
                  </div>
                )}
                <input type="file" accept="image/*" style={{ display: 'none' }} disabled={uploading} onChange={handleUpload} />
              </label>
            </div>

            {/* Seasonal */}
            <div style={cardStyle}>
              <Toggle
                on={data.is_seasonal}
                onChange={v => onChange(d => ({ ...d, is_seasonal: v }))}
                label="เมนูตามฤดูกาล (Seasonal)"
                icon="☀️"
              />
              {data.is_seasonal && (
                <input aria-label="หมายเหตุเมนูตามฤดูกาล"
                  value={data.seasonal_note}
                  onChange={set('seasonal_note')}
                  style={{ ...inputStyle, marginTop: 10 }}
                  placeholder="หมายเหตุ เช่น มีเฉพาะเดือนธันวา-กุมภา..."
                />
              )}
            </div>
          </>
        )}

        {/* ════════ STEP 2: Pricing ════════ */}
        {step === 2 && (
          <>
            {/* Cost connection */}
            <div style={cardStyle}>
              <div style={sectionLabel}>เชื่อมกับสูตรต้นทุน</div>
              {costPerCup ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', backgroundColor: GREEN + '14', borderRadius: 10, border: `1px solid ${GREEN}33` }}>
                  <span style={{ fontSize: 18 }}>✓</span>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: GREEN }}>เชื่อมกับสูตรต้นทุนแล้ว</div>
                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>
                      ต้นทุน/แก้ว: <span style={{ color: '#fff', fontWeight: 600 }}>{fmtLAK(costPerCup)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ padding: '12px 16px', backgroundColor: GOLD + '0d', borderRadius: 10, border: `1px solid ${GOLD}22`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 16 }}>💡</span>
                      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>
                        {priceLocked ? 'ต้นทุนแยกร้อน / เย็น ดูได้ในการ์ดเมนูและหน้าสร้างสูตร' : 'ยังคิดต้นทุนไม่ได้ — ยังไม่มีสูตร หรือวัตถุดิบยังไม่มีราคาทุน'}
                      </div>
                    </div>
                    {onSwitchToRecipeCost && (
                      <button
                        type="button"
                        onClick={() => onSwitchToRecipeCost('')}
                        style={{ ...btnStyleSm(GOLD + '22', GOLD), whiteSpace: 'nowrap', flexShrink: 0 }}
                      >
                        🧮 สร้างสูตร
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Price — large prominent */}
            <div style={cardStyle}>
              <div style={sectionLabel}>ราคาขาย *</div>
              {priceLocked && (
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 8 }}>เมนูนี้แยกราคา ร้อน / เย็น — กดยกเลิกฟอร์มนี้ แล้วแก้ราคาที่ส่วน “ราคาขาย” ในการ์ดเมนู</div>
              )}
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12 }}>
                <MoneyInput ariaLabel="ราคาขาย (กีบ)"
                  value={data.price_str}
                  onChange={v => onChange(d => ({ ...d, price_str: v }))}
                  style={{ ...inputStyle, fontSize: 24, height: 60, fontWeight: 800, paddingRight: 36, flex: 1, opacity: priceLocked ? 0.5 : 1 }}
                  placeholder="0"
                  disabled={priceLocked}
                />
                <span style={{ fontSize: 18, color: GOLD, fontWeight: 700, flexShrink: 0 }}>₭</span>
              </div>

              {/* Margin indicator: here before a price too. If it came in when the price field is left, the save button would move away from the finger */}
              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  {/* in place of the label, not below it: a line that comes in would move the save button */}
                  <span style={{ fontSize: 13, color: margin !== null && margin < 40 ? RED : 'rgba(255,255,255,0.55)' }}>{margin !== null && margin < 40 ? 'กำไรต่ำกว่า 40% อาจไม่คุ้ม' : 'กำไรขั้นต้น'}</span>
                  <span style={{ fontSize: 18, fontWeight: 800, color: marginColor }}>
                    {margin !== null ? `${margin}%` : '—'}
                  </span>
                </div>
                <div style={{ height: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, margin ?? 0))}%`, backgroundColor: marginColor, borderRadius: 3, transition: 'width .3s' }} />
                </div>
                {suggested && (
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>
                    ราคาแนะนำ (กำไร 50-70%):&nbsp;
                    <span style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>
                      {suggested.lo.toLocaleString()} – {suggested.hi.toLocaleString()} ₭
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Prep time + Calories */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={cardStyle}>
                <div style={sectionLabel}>เวลาเตรียม</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input aria-label="เวลาเตรียม (นาที)" value={data.prep_str} onChange={set('prep_str')} type="number" min="0"
                    style={{ ...inputStyle, flex: 1 }} placeholder="5" />
                  <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', flexShrink: 0 }}>นาที</span>
                </div>
              </div>
              <div style={cardStyle}>
                <div style={sectionLabel}>แคลอรี่</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input aria-label="แคลอรี่ (kcal)" value={data.cal_str} onChange={set('cal_str')} type="number" min="0"
                    style={{ ...inputStyle, flex: 1 }} placeholder="120" />
                  <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', flexShrink: 0 }}>kcal</span>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ════════ STEP 3: Details (optional) ════════ */}
        {step === 3 && (
          <>
            {/* Allergens */}
            <div style={cardStyle}>
              <div style={sectionLabel}>สารก่อภูมิแพ้</div>
              <AllergenToggle selected={data.allergens} onChange={v => onChange(d => ({ ...d, allergens: v }))} />
            </div>

            {/* Description — Thai only */}
            <div style={cardStyle}>
              <div style={sectionLabel}>คำอธิบายเมนู (ไทย)</div>
              <textarea aria-label="คำอธิบายเมนู (ไทย)"
                value={data.description_th}
                onChange={set('description_th')}
                style={{ ...inputStyle, height: 80, resize: 'vertical' as const }}
                placeholder="อธิบายเมนูสั้นๆ เช่น กาแฟลาเต้เข้มข้น หอมกลิ่นนม..."
              />
            </div>

          </>
        )}
      </div>

      {/* ── Bottom action bar ── */}
      <div style={{ padding: '16px 24px', borderTop: `1px solid ${BORDER}`, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', backgroundColor: '#0a0a0a' }}>
        {step > 1 && (
          <button onClick={() => setStep(s => s - 1)} style={btnStyle('rgba(255,255,255,0.08)')}>
            ← ย้อนกลับ
          </button>
        )}
        <div style={{ flex: 1 }} />
        <button onClick={onCancel} style={{ ...btnStyle('rgba(255,255,255,0.06)'), color: 'rgba(255,255,255,0.55)' }}>
          ยกเลิก
        </button>
        {step < 3 && (
          <button onClick={goNext} style={btnStyle('rgba(255,255,255,0.1)')}>
            ถัดไป →
          </button>
        )}
        <button onClick={onSave} disabled={saving || uploading} style={{ ...btnStyle(GOLD), fontWeight: 800, fontSize: 15, paddingLeft: 24, paddingRight: 24 }}>
          {saving ? 'กำลังบันทึก...' : '✓ บันทึก'}
        </button>
      </div>
    </div>
  )
}

// ─── RecipeCard ───────────────────────────────────────────────────────────────

function RecipeCard({
  r, variants, costs, isOwner, categories, onReload, onArchive, onSwitchToRecipeCost,
}: {
  r: RecipeFull
  variants: MenuVariantRow[] | null
  costs: MenuCostRow[] | null
  isOwner: boolean
  categories: Category[]
  onReload: () => void
  onArchive: (id: string) => void
  onSwitchToRecipeCost?: (menuId: string) => void
}) {
  const [open,       setOpen]       = useState(false)
  const [editing,    setEditing]    = useState(false)
  const [editData,   setEditData]   = useState<RecipeFullEdit>(toEdit(r))
  const [saving,     setSaving]     = useState(false)
  const [history,    setHistory]    = useState<DaySale[] | null>(null)
  const [histLoading,setHistLoading]= useState(false)
  const [msg,        setMsg]        = useState<Notice | null>(null)
  const [archiving,  setArchiving]  = useState(false)

  const showMsg = (text: string, ok = false) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3000) }

  async function loadHistory() {
    if (history !== null) return
    setHistLoading(true)
    const { data, error } = await authClient.rpc('get_recipe_sales_history', { p_recipe_id: r.id, p_days: 7 })
    setHistLoading(false)
    // left null on failure so opening the card again retries
    if (error) { showMsg('โหลดยอดขาย 7 วันไม่ได้: ' + dbErrorText(error)); return }
    setHistory((data as DaySale[]) ?? [])
  }

  function handleExpand() {
    const next = !open
    setOpen(next)
    if (next) loadHistory()
  }

  async function toggleActive(e: React.MouseEvent) {
    e.stopPropagation()
    const { data, error } = await authClient.rpc('toggle_recipe_active', { p_recipe_id: r.id })
    if (error) { showMsg(dbErrorText(error)); return }
    if (data) onReload()
  }

  async function saveEdit() {
    const price = parseFloat(editData.price_str)
    if (isNaN(price) || price <= 0) { showMsg('ราคาต้องมากกว่า 0 ₭'); return }
    setSaving(true)
    // update_recipe_full still writes this column: send the value save_recipe_lines last set,
    // read now, not the one loaded with this tab (the recipe page may have changed it since)
    const cur = await authClient.from('recipes').select('cost_per_cup_lak').eq('id', r.id).single()
    if (cur.error) { showMsg('โหลดต้นทุนล่าสุดไม่ได้: ' + dbErrorText(cur.error)); setSaving(false); return }
    // first, and nothing else if it fails: with the price saved and this not, the card could keep the old price and write it back later
    const kindErr = await saveAsksOptions(r.id, editData.asks_options ?? asksDrinkOptions(editData.category_id, categories))
    if (kindErr) { showMsg('เกิดข้อผิดพลาด: ยังไม่ได้บันทึก ลองอีกครั้ง: ' + kindErr); setSaving(false); return }
    const { error } = await authClient.rpc('update_recipe_full', {
      p_recipe_id:      r.id,
      p_product_name:   editData.product_name || editData.product_name_th,
      p_name_th:        editData.product_name_th,
      p_name_lo:        editData.product_name_lo,
      p_description_en: editData.description_en,
      p_description_th: editData.description_th,
      p_description_lo: editData.description_lo,
      p_price:          price,
      p_cost_per_cup:   (cur.data as { cost_per_cup_lak: number | null }).cost_per_cup_lak,
      p_prep_time:      parseInt(editData.prep_str) || null,
      p_calories:       parseInt(editData.cal_str) || null,
      p_allergens:      editData.allergens,
      p_category_id:    editData.category_id || null,
      p_is_seasonal:    editData.is_seasonal,
      p_seasonal_note:  editData.seasonal_note,
      p_image_url:      editData.image_url,
    })
    if (error) showMsg('บันทึกไม่สำเร็จ: ' + dbErrorText(error))
    else { showMsg('บันทึกสำเร็จ', true); setEditing(false); onReload() }
    setSaving(false)
  }

  async function archiveMenu(e: React.MouseEvent) {
    e.stopPropagation()
    setArchiving(true)
    const { data, error } = await authClient
      .from('recipes')
      .update({ is_active: false, is_archived: true })
      .eq('id', r.id)
      .select('id')
    if (!error && data?.length) {
      onArchive(r.id)
    } else {
      showMsg(error ? dbErrorText(error) : 'ซ่อนเมนูได้เฉพาะบัญชีเจ้าของร้าน')
      setArchiving(false)
    }
  }

  const summary = costs ? costSummary(costs) : []
  const single  = summary.length === 1 && summary[0].label === '' ? summary[0] : null
  const histMax = history ? Math.max(...history.map(d => d.sales), 1) : 1
  void histMax

  return (
    <div style={{
      backgroundColor: CARD,
      border: `1px solid ${open ? GOLD + '44' : BORDER}`,
      borderRadius: 12, overflow: 'hidden',
      opacity: r.is_active ? 1 : 0.55,
      transition: 'border-color .2s',
    }}>
      {/* ── Card header (click to expand) ── */}
      <div onClick={handleExpand} style={{ padding: '14px 16px', cursor: 'pointer', userSelect: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          {/* Status toggle */}
          <button
            onClick={toggleActive}
            title={r.is_active ? 'ปิดเมนู' : 'เปิดเมนู'}
            style={{
              width: 34, height: 19, borderRadius: 10, border: 'none', cursor: 'pointer', flexShrink: 0, marginTop: 3,
              backgroundColor: r.is_active ? GOLD : 'rgba(255,255,255,0.1)', transition: 'background .2s',
            }}
          />

          {/* Image */}
          {r.image_url && (
            <img src={r.image_url} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8, flexShrink: 0, border: `1px solid ${BORDER}` }} />
          )}

          {/* Name + badges */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>{r.product_name_th || r.product_name}</span>
              {r.product_name_th && r.product_name && r.product_name !== r.product_name_th && (
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{r.product_name}</span>
              )}
              {r.is_seasonal && <Badge label="Seasonal" bg={GOLD + '22'} color={GOLD} />}
              {!r.is_active && <Badge label="ปิด" bg="rgba(255,255,255,0.06)" color="rgba(255,255,255,0.55)" />}
            </div>
            {r.product_name_lo && (
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 1 }}>{r.product_name_lo}</div>
            )}
            {r.category && (
              <div style={{ marginTop: 4 }}>
                <Badge label={r.category} bg={GOLD + '18'} color={GOLD} />
              </div>
            )}
          </div>

          {/* Price + cost */}
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: GOLD }}>{fmtLAK(r.price_lak)}</div>
            <VariantPriceLine variants={variants ?? []} />
            {summary.some(c => c.cost != null) && (
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 1 }}>
                ต้นทุน {summary.map(c => c.label + (c.cost != null ? fmtLAK(Math.round(c.cost)) : '—')).join(' · ')}
              </div>
            )}
          </div>

          <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 4, flexShrink: 0 }}>{open ? '▲' : '▼'}</span>
        </div>

        {/* Stats row */}
        <div style={{ display: 'flex', gap: 14, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px' }}>กำไร</span>
            {costs === null ? (
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>—</span>
            ) : summary.every(c => c.margin === null) ? (
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>ยังไม่มีต้นทุน</span>
            ) : summary.map(c => (
              <span key={c.key} style={{ fontSize: 12, fontWeight: 700, color: marginColorOf(c.margin) }}>{c.label}{c.margin === null ? '—' : c.margin + '%'}</span>
            ))}
          </div>
          {r.preparation_time && (
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>⏱ {r.preparation_time}m</div>
          )}
          {r.calories && (
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>{r.calories} kcal</div>
          )}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, flexShrink: 0 }}>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px' }}>30 วัน</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>{r.total_qty_30d} แก้ว</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', letterSpacing: '1px' }}>ยอดรวม</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: GOLD }}>{fmtK(r.total_sales_30d)}</div>
            </div>
          </div>
        </div>

        {r.allergens && r.allergens.length > 0 && (
          <div style={{ display: 'flex', gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
            {r.allergens.map(a => <Badge key={a} label={a} bg={ORANGE + '18'} color={ORANGE} />)}
          </div>
        )}
      </div>

      {/* ── Action buttons row (always visible) ── */}
      {/* ── Action buttons row (always visible) ── */}
      <div
        onClick={e => e.stopPropagation()}
        style={{ display: 'flex', gap: 6, padding: '0 16px 12px', alignItems: 'center' }}
      >
        <button
          onClick={e => { e.stopPropagation(); setEditing(true); setEditData(toEdit(r)); setOpen(true); loadHistory() }}
          style={{ ...btnStyleSm(GOLD + '18', GOLD), fontSize: 12 }}
        >
          ✏️ แก้ไข
        </button>
        {onSwitchToRecipeCost && (
          <button
            onClick={e => { e.stopPropagation(); onSwitchToRecipeCost(r.id) }}
            style={{ ...btnStyleSm('rgba(76,186,127,0.12)', GREEN), fontSize: 12 }}
          >
            🧮 ต้นทุน
          </button>
        )}
        <div style={{ flex: 1 }} />
        {msg && <span style={{ fontSize: 11, color: msg.ok ? GREEN : RED }}>{msg.text}</span>}
        <button
          onClick={archiveMenu}
          disabled={archiving}
          style={{ ...btnStyleSm('rgba(255,165,0,0.1)', ORANGE), fontSize: 12, opacity: archiving ? 0.5 : 1 }}
        >
          {archiving ? '...' : '🗑️ ซ่อนเมนู'}
        </button>
      </div>

      {/* ── Expanded detail ── */}
      {open && !editing && (
        <div style={{ borderTop: `1px solid ${BORDER}`, padding: '16px 16px', backgroundColor: '#0d0d0d' }}>
          {variants === null ? (
            <div style={{ marginBottom: 14, fontSize: 12, color: RED }}>โหลดราคา ร้อน / เย็น ไม่ได้ — แก้ราคาไม่ได้จนกว่าจะโหลดหน้าใหม่</div>
          ) : isOwner ? (
            <VariantPricesEditor recipeId={r.id} variants={variants} menuPrice={r.price_lak} onSaved={onReload} />
          ) : (
            <div style={{ marginBottom: 14, fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>ราคาขายแก้ได้เฉพาะบัญชีเจ้าของร้าน</div>
          )}
          {(r.description_en || r.description_th || r.description_lo) && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>คำอธิบาย</div>
              {r.description_th && <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', marginBottom: 4 }}>{r.description_th}</div>}
              {r.description_en && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 3 }}>{r.description_en}</div>}
              {r.description_lo && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>{r.description_lo}</div>}
            </div>
          )}

          {r.seasonal_note && (
            <div style={{ marginBottom: 14, padding: '8px 12px', backgroundColor: GOLD + '12', borderRadius: 6, border: `1px solid ${GOLD}22` }}>
              <span style={{ fontSize: 11, color: GOLD }}>Seasonal: </span>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>{r.seasonal_note}</span>
            </div>
          )}

          {r.ingredients && r.ingredients.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 8 }}>ส่วนผสม</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {r.ingredients.map(ing => (
                  <div key={ing.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 10px', backgroundColor: CARD2, borderRadius: 6 }}>
                    <div>
                      <span style={{ fontSize: 13, color: '#fff' }}>{ing.name}</span>
                      {ing.name_th && <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginLeft: 6 }}>{ing.name_th}</span>}
                    </div>
                    <span style={{ fontSize: 12, color: GOLD, fontWeight: 600 }}>{ing.qty_required} {ing.unit}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 8 }}>ยอดขาย 7 วัน</div>
            {histLoading ? (
              <div style={{ height: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ width: 20, height: 20, borderRadius: '50%', border: `2px solid ${GOLD}33`, borderTopColor: GOLD, animation: 'spin .7s linear infinite' }} />
              </div>
            ) : history && history.length > 0 ? (
              <div style={{ height: 80 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={history} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                    <XAxis dataKey="day" tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 9 }}
                      tickFormatter={v => { const d = new Date(v + 'T00:00:00'); return (d.getMonth() + 1) + '/' + d.getDate() }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#1a1a1a', border: `1px solid ${GOLD}44`, borderRadius: 6, fontSize: 11 }}
                      labelStyle={{ color: 'rgba(255,255,255,0.55)' }}
                      formatter={(v) => [fmtLAK(Number(v ?? 0)), 'ยอดขาย']}
                    />
                    <Bar dataKey="sales" radius={[3, 3, 0, 0]}>
                      {history.map((d, i) => (
                        <Cell key={i} fill={d.sales > 0 ? GOLD : 'rgba(255,255,255,0.06)'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>ยังไม่มีข้อมูลการขาย</div>
            )}
          </div>

          {msg && <Toast msg={msg} />}
        </div>
      )}

      {/* ── Edit wizard ── */}
      {open && editing && (
        <div style={{ borderTop: `1px solid ${BORDER}` }}>
          {msg && <div style={{ padding: '8px 16px' }}><Toast msg={msg} /></div>}
          <MenuWizard
            data={editData}
            onChange={setEditData}
            categories={categories}
            saving={saving}
            onSave={saveEdit}
            onCancel={() => setEditing(false)}
            costPerCup={single?.cost ?? undefined}
            onSwitchToRecipeCost={onSwitchToRecipeCost}
            priceLocked={variants === null || priceInMenuFormLocked(variants)}
          />
        </div>
      )}
    </div>
  )
}

// ─── ArchivedCard ────────────────────────────────────────────────────────────

function ArchivedCard({
  r, onRestore,
}: {
  r: RecipeFull
  onRestore: (id: string) => void
}) {
  const [working, setWorking] = useState(false)
  const [msg,     setMsg]     = useState<Notice | null>(null)

  const displayName = r.product_name_th || r.product_name

  async function restore() {
    setWorking(true)
    const { data, error } = await authClient
      .from('recipes')
      .update({ is_archived: false, is_active: true })
      .eq('id', r.id)
      .select('id')
    if (!error && data?.length) {
      onRestore(r.id)
    } else {
      setMsg({ ok: false, text: error ? dbErrorText(error) : 'คืนค่าเมนูได้เฉพาะบัญชีเจ้าของร้าน' })
      setTimeout(() => setMsg(null), 3500)
      setWorking(false)
    }
  }

  return (
    <div style={{
      backgroundColor: CARD,
      border: `1px solid ${BORDER}`,
      borderRadius: 10, overflow: 'hidden', opacity: 0.75,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px' }}>
        {r.image_url && (
          <img src={r.image_url} alt="" style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)' }}>{displayName}</div>
          {r.category && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 1 }}>{r.category}</div>}
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', flexShrink: 0 }}>
          {r.price_lak.toLocaleString()} ₭
        </div>
        <button
          onClick={restore}
          disabled={working}
          style={{ ...btnStyleSm(GREEN + '18', GREEN), fontSize: 12, flexShrink: 0 }}
        >
          ♻️ คืนค่า
        </button>
      </div>
      {msg && <div style={{ padding: '0 14px 10px' }}><Toast msg={msg} /></div>}
    </div>
  )
}

// ─── MenuTab ──────────────────────────────────────────────────────────────────

export default function MenuTab({ onSwitchToRecipeCost }: { onSwitchToRecipeCost?: (menuId: string) => void }) {
  const [recipes,      setRecipes]      = useState<RecipeFull[]>([])
  const [variants,     setVariants]     = useState<MenuVariantRow[]>([])
  const [variantsErr,  setVariantsErr]  = useState<string | null>(null)
  const [costs,        setCosts]        = useState<MenuCostRow[] | null>(null)
  const [costsErr,     setCostsErr]     = useState<string | null>(null)
  const { shopId, loading: shopLoading, error: shopErr } = useShop()
  const [categories,   setCategories]   = useState<Category[]>([])
  const [loading,      setLoading]      = useState(true)
  const [showForm,     setShowForm]     = useState(false)
  const [newData,      setNewData]      = useState<RecipeFullEdit>(emptyEdit())
  const [saving,       setSaving]       = useState(false)
  const [msg,          setMsg]          = useState<Notice | null>(null)
  const [search,           setSearch]           = useState('')
  const [filterCatId,      setFilterCatId]      = useState<string | null>(null)
  const [archivedExpanded, setArchivedExpanded] = useState(false)

  const [loadErr,      setLoadErr]      = useState('')

  const showMsg = (text: string, ok = false) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500) }

  // the spinner only on the first load: a reload after a save must keep the open cards open
  const load = useCallback(async () => {
    const [rRes, cRes, vRes, mcRes, kRes] = await Promise.all([
      authClient.rpc('get_menu_with_stats'),
      supabase.from('categories').select('id, name, name_th, name_lo, parent_id').eq('is_active', true).order('sort_order'),
      authClient.from('menu_variants').select('id, recipe_id, kind, price_lak, is_active'),
      authClient.rpc('get_menu_costs'),
      authClient.from('recipes').select('id, requires_customization'),
    ])
    // owner / manager only (42501 for anyone else: they see "—"); any other failure is shown
    setCosts(mcRes.error ? null : (mcRes.data as MenuCostRow[]) ?? [])
    setCostsErr(mcRes.error && mcRes.error.code !== '42501' ? dbErrorText(mcRes.error) : null)
    const listErr = rRes.error ?? cRes.error ?? kRes.error
    setLoadErr(listErr ? dbErrorText(listErr) : '')
    if (!rRes.error && !kRes.error) {
      const asks = new Map((kRes.data ?? []).map(k => [k.id as string, k.requires_customization !== false]))
      setRecipes(((rRes.data as RecipeFull[]) ?? []).map(m => ({ ...m, requires_customization: asks.get(m.id) ?? true })))
    }
    setVariants((vRes.data as MenuVariantRow[]) ?? [])
    setVariantsErr(vRes.error ? dbErrorText(vRes.error) : null)
    setCategories((cRes.data as Category[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createRecipe() {
    const name = newData.product_name.trim() || newData.product_name_th.trim()
    if (!name) { showMsg('กรุณาระบุชื่อเมนู'); return }
    const price = parseFloat(newData.price_str)
    if (isNaN(price) || price <= 0) { showMsg('ราคาต้องมากกว่า 0 ₭'); return }
    setSaving(true)
    const { data: newId, error } = await authClient.rpc('create_recipe_full', {
      p_product_name:   name,
      p_name_th:        newData.product_name_th,
      p_name_lo:        newData.product_name_lo,
      p_description_en: newData.description_en,
      p_description_th: newData.description_th,
      p_description_lo: newData.description_lo,
      p_price:          price,
      p_cost_per_cup:   null,
      p_prep_time:      parseInt(newData.prep_str) || null,
      p_calories:       parseInt(newData.cal_str) || null,
      p_allergens:      newData.allergens,
      p_category_id:    newData.category_id || null,
      p_is_seasonal:    newData.is_seasonal,
      p_seasonal_note:  newData.seasonal_note,
      p_image_url:      newData.image_url,
    })
    if (!error) {
      // a new row starts as a drink (column default)
      const asks = newData.asks_options ?? asksDrinkOptions(newData.category_id, categories)
      const kindErr = asks ? null : await saveAsksOptions(newId as string, false)
      setShowForm(false)
      setNewData(emptyEdit())
      await load()
      showMsg(kindErr ? `เกิดข้อผิดพลาด: เพิ่มเมนูแล้ว แต่ยังตั้งเป็นอาหารไม่ได้ กดแก้ไขเมนูนี้แล้วลองอีกครั้ง: ${kindErr}` : 'เพิ่มเมนูสำเร็จ', !kindErr)
    } else {
      showMsg('เพิ่มเมนูไม่สำเร็จ: ' + dbErrorText(error))
    }
    setSaving(false)
  }

  const activeRecipes   = recipes.filter(r => !r.is_archived)
  const archivedRecipes = recipes.filter(r => r.is_archived)

  // Category filter counts — only active recipes
  const catCounts = categories.reduce<Record<string, number>>((acc, c) => {
    acc[c.id] = activeRecipes.filter(r => r.category_id === c.id).length
    return acc
  }, {})

  const filtered = activeRecipes.filter(r => {
    const matchSearch = !search ||
      (r.product_name_th ?? '').includes(search) ||
      r.product_name.toLowerCase().includes(search.toLowerCase()) ||
      (r.category ?? '').toLowerCase().includes(search.toLowerCase())
    const matchCat = filterCatId === null || r.category_id === filterCatId
    return matchSearch && matchCat
  })

  if (loading) return <LoadingSpinner />

  return (
    <div>
      {/* ── Header bar ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: GOLD, letterSpacing: '2px', textTransform: 'uppercase' }}>
          เมนูทั้งหมด{!loadErr && ` (${activeRecipes.length})`}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input data-filter aria-label="ค้นหาเมนู"
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="ค้นหา..." style={{ ...inputStyle, width: 180, padding: '6px 12px' }}
          />
          <button
            onClick={() => {
              const date = new Date().toISOString().slice(0, 10)
              downloadCsv([
                ['ชื่อ (TH)', 'ชื่อ (EN)', 'หมวดหมู่', 'ราคา (₭)', 'ต้นทุน (₭)', 'กำไร %', 'สถานะ'],
                ...activeRecipes.map(r => [
                  r.product_name_th || '',
                  r.product_name,
                  r.category || '',
                  String(r.price_lak),
                  r.cost_per_cup_lak ? String(r.cost_per_cup_lak) : '',
                  Number(r.calc_cost) > 0 ? String(r.margin_pct) : 'ยังไม่มีต้นทุน',
                  r.is_active ? 'เปิด' : 'ปิด',
                ]),
              ], `alan-menu-${date}.csv`)
            }}
            style={btnStyleSm(GREEN + '18', GREEN)}
            title="Export เมนูเป็น CSV"
          >
            ⬇ CSV
          </button>
          <button onClick={() => { setShowForm(!showForm); setNewData(emptyEdit()) }} style={btnStyle(GOLD)}>
            {showForm ? '✕ ปิด' : '+ เพิ่มเมนู'}
          </button>
        </div>
      </div>

      {/* ── Category filter pills ── */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <button
          onClick={() => setFilterCatId(null)}
          style={{
            padding: '5px 14px', borderRadius: 20, fontSize: 12, cursor: 'pointer', transition: 'all .15s',
            border: `1px solid ${filterCatId === null ? GOLD : 'rgba(255,255,255,0.12)'}`,
            backgroundColor: filterCatId === null ? GOLD + '22' : 'transparent',
            color: filterCatId === null ? GOLD : 'rgba(255,255,255,0.55)',
          }}
        >
          ทั้งหมด ({activeRecipes.length})
        </button>
        {categories.map(c => {
          const sel = filterCatId === c.id
          const cnt = catCounts[c.id] ?? 0
          return (
            <button
              key={c.id}
              onClick={() => setFilterCatId(sel ? null : c.id)}
              style={{
                padding: '5px 14px', borderRadius: 20, fontSize: 12, cursor: 'pointer', transition: 'all .15s',
                border: `1px solid ${sel ? GOLD : 'rgba(255,255,255,0.12)'}`,
                backgroundColor: sel ? GOLD + '22' : 'transparent',
                color: sel ? GOLD : 'rgba(255,255,255,0.55)',
              }}
            >
              {c.name_th || c.name} ({cnt})
            </button>
          )
        })}
      </div>

      <Toast msg={msg} />
      {loadErr && <LoadError what="เมนูหรือหมวดหมู่" error={loadErr} onRetry={() => void load()} />}

      {/* ── Add wizard ── */}
      {showForm && (
        <div style={{ marginBottom: 20 }}>
          <MenuWizard
            data={newData}
            onChange={setNewData}
            categories={categories}
            saving={saving}
            onSave={createRecipe}
            onCancel={() => setShowForm(false)}
            onSwitchToRecipeCost={onSwitchToRecipeCost}
          />
        </div>
      )}

      {shopId ? <ExtraShotSettings shopId={shopId} /> : !shopLoading && (
        <div style={{ marginBottom: 12, fontSize: 12, color: shopErr ? RED : 'rgba(255,255,255,0.55)' }}>{shopErr || 'Extra shot และราคาขาย แก้ได้เฉพาะบัญชีเจ้าของร้าน'}</div>
      )}
      {costsErr && <div style={{ marginBottom: 12, fontSize: 12, color: RED }}>โหลดต้นทุนไม่ได้: {costsErr} — ลองโหลดหน้าใหม่</div>}
      {variantsErr && <div style={{ marginBottom: 12, fontSize: 12, color: RED }}>โหลดราคา ร้อน / เย็น ไม่ได้: {variantsErr} — ราคาที่แสดงอาจไม่ครบ ลองโหลดหน้าใหม่</div>}

      {/* ── Grid ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 12 }}>
        {filtered.map(r => (
          <RecipeCard
            key={r.id}
            r={r}
            variants={variantsErr ? null : variants.filter(v => v.recipe_id === r.id)}
            costs={costs && costs.filter(c => c.recipe_id === r.id)}
            isOwner={!!shopId}
            categories={categories}
            onReload={load}
            onArchive={(id) => {
              setRecipes(prev => prev.map(x => x.id === id ? { ...x, is_active: false, is_archived: true } : x))
              showMsg('ซ่อนเมนูเรียบร้อยแล้ว — ดูได้ในส่วน "เมนูที่ซ่อนไว้"', true)
            }}
            onSwitchToRecipeCost={onSwitchToRecipeCost}
          />
        ))}
        {!loadErr && filtered.length === 0 && (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', color: 'rgba(255,255,255,0.55)', padding: 40, fontSize: 14 }}>
            ไม่พบเมนู
          </div>
        )}
      </div>

      {/* ── Archived section ── */}
      {archivedRecipes.length > 0 && (
        <div style={{ marginTop: 28 }}>
          <button
            onClick={() => setArchivedExpanded(v => !v)}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, width: '100%',
              background: 'none', border: `1px solid ${BORDER}`, borderRadius: 10,
              padding: '10px 16px', cursor: 'pointer', color: 'rgba(255,255,255,0.55)',
              fontSize: 13, marginBottom: archivedExpanded ? 10 : 0,
            }}
          >
            <span style={{ fontSize: 15 }}>{archivedExpanded ? '▼' : '▶'}</span>
            <span>เมนูที่ซ่อนไว้</span>
            <span style={{
              marginLeft: 6, padding: '2px 9px', borderRadius: 10, fontSize: 11,
              backgroundColor: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.55)',
            }}>
              {archivedRecipes.length}
            </span>
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>
              กดคืนค่าเพื่อนำกลับมาขาย
            </span>
          </button>

          {archivedExpanded && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {archivedRecipes.map(r => (
                <ArchivedCard
                  key={r.id}
                  r={r}
                  onRestore={(id) => {
                    setRecipes(prev => prev.map(x => x.id === id ? { ...x, is_archived: false, is_active: true } : x))
                    showMsg('คืนค่าเมนูเรียบร้อยแล้ว', true)
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
