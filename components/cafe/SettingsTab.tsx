'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { markSaved, mayLeave, useUnsaved } from '@/lib/unsaved'
import { supabase } from '@/lib/supabase'
import { RECEIPT_LAYOUT_DEFAULTS, SHOP_DEVICE_KEYS, applyShopSettingsToDevice, readDeviceShopSetting } from '@/lib/shop-device-settings'
import { DEFAULT_RATES, parseDisplayCurrencies, parseRates } from '@/lib/currency'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { COST_KEYS } from '@/components/cafe/ShopCostSection'
import { DAYS_OF_WEEK, Field, LoadingSpinner, SettingsToggle, btnStyle, btnStyleSm, inputStyle, type PaymentBank } from '@/components/cafe/shared'
import { CurrencySection } from '@/components/shop/CurrencySection'
import { BAD, CARD, CTL, LINE, MAIN, OK, RAISED, WARN, tint } from '@/lib/site-colors'
import { MoneyInput } from '@/components/MoneyInput'

type FullSettings = {
  shop_name: string; shop_name_th: string; shop_name_lo: string
  shop_address: string; shop_phone: string; shop_email: string
  shop_facebook: string; shop_instagram: string; shop_line: string
  open_time: string; close_time: string; open_days: string
  currency_primary: string; currency_secondary: string
  vat_percent: string; service_charge_percent: string; receipt_auto_print: string
  discount_round_step: string
  ticker_text: string; queue_ticker_text: string; queue_display_mode: string
  low_stock_alert_line_token: string; daily_report_line_token: string
  low_stock_alert_enabled: string; daily_report_enabled: string
  ai_analyst_enabled: string
  alan_insights_enabled: string
  payment_banks: string
  qr_payment_number: string
  qr_payment_name: string
  shop_lat: string
  shop_lng: string
  // Telegram notifications
  telegram_bot_token: string; telegram_chat_id: string; telegram_enabled: string
  telegram_notify_low_stock: string; telegram_notify_daily_report: string
  telegram_notify_large_order: string; telegram_large_order_threshold: string
  receipt_footer: string
  // Shop-wide receipt layout + exchange rates (migration 056); each device keeps a copy
  receipt_show_logo: string; receipt_show_receipt_num: string; receipt_show_staff: string
  receipt_show_queue_large: string; receipt_show_item_price: string
  receipt_extra_line_1: string; receipt_extra_line_2: string; receipt_blank_lines: string
  exchange_rates: string; display_currencies: string
}

const DEFAULT_SETTINGS: FullSettings = {
  shop_name: '', shop_name_th: '', shop_name_lo: '',
  shop_address: '', shop_phone: '', shop_email: '',
  shop_facebook: '', shop_instagram: '', shop_line: '',
  open_time: '07:00', close_time: '22:00', open_days: '["mon","tue","wed","thu","fri","sat","sun"]',
  currency_primary: 'LAK', currency_secondary: 'THB',
  vat_percent: '0', service_charge_percent: '0', receipt_auto_print: 'false',
  discount_round_step: '1000',
  ticker_text: '', queue_ticker_text: '', queue_display_mode: 'standard',
  low_stock_alert_line_token: '', daily_report_line_token: '',
  low_stock_alert_enabled: 'false', daily_report_enabled: 'false',
  ai_analyst_enabled: 'false',
  alan_insights_enabled: 'true',
  payment_banks: '[]',
  qr_payment_number: '',
  qr_payment_name: '',
  shop_lat: '',
  shop_lng: '',
  telegram_bot_token: '', telegram_chat_id: '', telegram_enabled: 'false',
  telegram_notify_low_stock: 'true', telegram_notify_daily_report: 'true',
  telegram_notify_large_order: 'true', telegram_large_order_threshold: '500000',
  receipt_footer: '',
  ...RECEIPT_LAYOUT_DEFAULTS,
  exchange_rates: JSON.stringify(DEFAULT_RATES), display_currencies: '["USD","THB"]',
}

// This page runs as the anon role, so secrets must never be loaded into or saved from the browser.
const SECRET_SETTING_KEYS: readonly string[] = ['telegram_bot_token', 'low_stock_alert_line_token', 'daily_report_line_token']

const HIDDEN_UNTIL_FIXED: boolean = false

const SAVABLE_SETTING_KEYS = (Object.keys(DEFAULT_SETTINGS) as (keyof FullSettings)[])
  .filter(k => !SECRET_SETTING_KEYS.includes(k))

const isSavableKey = (k: string): k is keyof FullSettings => (SAVABLE_SETTING_KEYS as string[]).includes(k)

// Shop costs live in ต้นทุนและกำไร now, but backups still carry them
const isBackupKey = (k: string): boolean => isSavableKey(k) || (COST_KEYS as string[]).includes(k)

// update_site_setting rejects these (migration 051); they go through update_payment_setting
const PAYMENT_SETTING_KEYS: readonly string[] = ['payment_banks', 'qr_payment_number', 'qr_payment_name']

// ─── Payment Bank Editor ───────────────────────────────────────────────────────

type BankForm = { name: string; account_number: string; account_name: string; color: string }

const emptyBankForm = (): BankForm => ({ name: '', account_number: '', account_name: '', color: '#1a6cb0' })

function PaymentBankEditor({ banks, onUpdate }: { banks: PaymentBank[]; onUpdate: (b: PaymentBank[]) => void }) {
  const [adding, setAdding] = useState(false)
  const [form,   setForm]   = useState<BankForm>(emptyBankForm())
  useUnsaved(adding && !!(form.name || form.account_number || form.account_name))

  function addBank() {
    if (!form.name.trim()) return
    onUpdate([...banks, { ...form, id: Date.now().toString() }])
    setForm(emptyBankForm()); setAdding(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {banks.map(bank => (
        <div key={bank.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', backgroundColor: RAISED, borderRadius: 8, border: '1px solid var(--site-line)' }}>
          <div style={{ width: 18, height: 18, borderRadius: 5, backgroundColor: bank.color, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-text)' }}>{bank.name}</div>
            <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 1 }}>
              {[bank.account_number, bank.account_name].filter(Boolean).join(' · ')}
            </div>
          </div>
          <button onClick={() => onUpdate(banks.filter(b => b.id !== bank.id))}
            style={{ background: 'none', border: 'none', color: 'var(--site-bad)', fontSize: 18, cursor: 'pointer', padding: '2px 4px', lineHeight: 1 }}>×</button>
        </div>
      ))}

      {adding ? (
        <div style={{ padding: 14, backgroundColor: RAISED, borderRadius: 8, border: `1px solid ${LINE}`, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label="ชื่อธนาคาร">
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={inputStyle} placeholder="BCEL, LDB, KBank..." />
            </Field>
            <Field label="สีปุ่ม">
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input aria-label="เลือกสีปุ่ม" type="color" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                  style={{ width: 36, height: 34, borderRadius: 6, border: `1px solid ${CTL}`, backgroundColor: 'transparent', cursor: 'pointer', padding: 2, flexShrink: 0 }} />
                <input aria-label="รหัสสีปุ่ม" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                  style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 12 }} placeholder="#1a6cb0" />
              </div>
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label="เลขบัญชี">
              <input value={form.account_number} onChange={e => setForm(f => ({ ...f, account_number: e.target.value }))} style={inputStyle} placeholder="001-234-5678" />
            </Field>
            <Field label="ชื่อบัญชี">
              <input value={form.account_name} onChange={e => setForm(f => ({ ...f, account_name: e.target.value }))} style={inputStyle} placeholder="ร้านอาลัน คอฟฟี่" />
            </Field>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={addBank} style={{ ...btnStyle(MAIN), fontSize: 12, padding: '8px 20px' }}>+ เพิ่ม</button>
            <button onClick={() => { setAdding(false); setForm(emptyBankForm()) }}
              style={{ ...btnStyle('var(--site-raised)'), fontSize: 12, padding: '8px 16px', color: 'var(--site-sec)' }}>ยกเลิก</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} style={{
          padding: '9px 0', borderRadius: 8, border: `1px dashed color-mix(in srgb, var(--site-river) 30%, transparent)`,
          backgroundColor: 'transparent', color: MAIN, fontSize: 13, cursor: 'pointer', fontWeight: 600,
        }}>+ เพิ่มธนาคาร / บัญชีรับโอน</button>
      )}
    </div>
  )
}

// ─── Settings Tab ─────────────────────────────────────────────────────────────

function SettingSection({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div style={{ backgroundColor: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: '20px 24px', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18, paddingBottom: 14, borderBottom: `1px solid ${LINE}` }}>
        <span style={{ fontSize: 18 }}>{icon}</span>
        <div style={{ fontSize: 12, color: MAIN, fontWeight: 600 }}>{title}</div>
      </div>
      {children}
    </div>
  )
}

export default function SettingsTab() {
  const [settings,       setSettings]       = useState<FullSettings>({ ...DEFAULT_SETTINGS })
  const [stored,         setStored]         = useState<FullSettings>({ ...DEFAULT_SETTINGS })
  useUnsaved(SAVABLE_SETTING_KEYS.some(k => settings[k] !== stored[k]))
  const [loading,        setLoading]        = useState(true)
  const [loadError,      setLoadError]      = useState(false)
  const [saving,         setSaving]         = useState(false)
  const [saved,          setSaved]          = useState(false)
  const [saveError,      setSaveError]      = useState<string | null>(null)
  const [importPreview,  setImportPreview]  = useState<Record<string, string> | null>(null)
  const [importError,    setImportError]    = useState<string | null>(null)
  const [importing,      setImporting]      = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // On a failed load the form would hold defaults, and saving would overwrite the real settings with them.
  function loadSettings() {
    setLoading(true); setLoadError(false)
    supabase.rpc('get_site_settings').then(({ data, error }) => {
      if (error || !data || typeof data !== 'object') {
        setLoadError(true)
      } else {
        // Drop null/undefined (so they don't overwrite string defaults), secrets, and unknown keys
        const cleaned = Object.fromEntries(
          Object.entries(data as Record<string, unknown>).filter(([k, v]) => v !== null && v !== undefined && isSavableKey(k))
        )
        // Until the shop has saved a value, start from what this device was using
        for (const k of Object.keys(SHOP_DEVICE_KEYS)) {
          if (k in cleaned) continue
          const v = readDeviceShopSetting(k)
          if (v === null) continue
          // VND = 1 kip was the old wrong built-in rate, not something the shop chose
          cleaned[k] = k === 'exchange_rates'
            ? JSON.stringify({ ...parseRates(v), ...(parseRates(v).VND === 1 ? { VND: DEFAULT_RATES.VND } : {}) })
            : v
        }
        setSettings(s => ({ ...s, ...cleaned }))
        setStored(s => ({ ...s, ...cleaned }))
      }
      setLoading(false)
    }, () => { setLoadError(true); setLoading(false) })
  }

  useEffect(() => { loadSettings() }, [])

  // Writes the given keys as the signed-in user (both RPCs are owner-only); returns the keys that failed
  // and the first error message (an RPC error doesn't throw).
  async function writeSettings(entries: [string, string][]): Promise<{ failed: string[]; reason: string }> {
    const results = await Promise.all(
      entries.map(([k, v]) => authClient.rpc(
        PAYMENT_SETTING_KEYS.includes(k) ? 'update_payment_setting' : 'update_site_setting',
        { p_key: k, p_value: v },
      ))
    )
    return {
      failed: entries.filter((_, i) => results[i].error).map(([k]) => k),
      reason: results.flatMap(r => r.error ? [dbErrorText(r.error)] : [])[0] ?? '',
    }
  }

  async function saveAll() {
    setSaving(true); setSaved(false); setSaveError(null); setImportError(null)
    try {
      const { failed, reason } = await writeSettings(SAVABLE_SETTING_KEYS.map(k => [k, String(settings[k] ?? '')]))
      if (failed.length) { setSaveError(`บันทึกไม่สำเร็จ ${failed.length} รายการ (${reason}): ${failed.join(', ')}`); return }
      setStored(settings)
      markSaved()
      applyShopSettingsToDevice(settings)
      const { logAccountEvent } = await import('@/lib/account-events')
      await logAccountEvent('shop_settings_updated' as never, 'Shop settings updated').catch(() => {})
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch {
      setSaveError('บันทึกไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setSaving(false)
    }
  }

  async function exportSettings() {
    const date = new Date().toISOString().slice(0, 10)
    const { data, error } = await supabase.rpc('get_site_settings')
    if (error || !data || typeof data !== 'object') { setImportError('Export ไม่สำเร็จ — โหลดต้นทุนร้านไม่ได้'); return }
    const d = data as Record<string, unknown>
    const costs = Object.fromEntries(COST_KEYS.filter(k => d[k] !== null && d[k] !== undefined).map(k => [k, String(d[k])]))
    const exportable = { ...Object.fromEntries(SAVABLE_SETTING_KEYS.map(k => [k, settings[k]])), ...costs }
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url; a.download = `alan-cafe-settings-${date}.json`; a.click()
    URL.revokeObjectURL(url)
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const parsed = JSON.parse(ev.target?.result as string)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          setImportPreview(null); setImportError('ไฟล์ไม่ถูกต้อง — ต้องเป็น JSON object'); return
        }
        const preview: Record<string, string> = {}
        const skipped: string[] = []
        for (const [k, v] of Object.entries(parsed)) {
          if (isBackupKey(k)) preview[k] = String(v ?? '')
          else skipped.push(k)
        }
        const skippedMsg = skipped.length
          ? `ข้าม ${skipped.length} รายการที่นำเข้าจากหน้านี้ไม่ได้ (token/ความลับ หรือไม่รู้จัก): ${skipped.join(', ')}`
          : null
        if (Object.keys(preview).length === 0) {
          setImportPreview(null)
          setImportError(`ไม่มีรายการที่นำเข้าได้${skippedMsg ? ` — ${skippedMsg}` : ''}`)
          return
        }
        setImportPreview(preview)
        setImportError(skippedMsg)
      } catch {
        setImportPreview(null); setImportError('JSON ไม่ถูกต้อง — ไม่สามารถอ่านไฟล์ได้')
      }
    }
    reader.readAsText(file)
  }

  async function confirmImport() {
    if (!importPreview) return
    // The ต้นทุนและกำไร tab holds the costs it loaded earlier; reload so it can't save them back over the import.
    // Asked before anything is written: staying afterwards would leave the old costs there.
    const reload = Object.keys(importPreview).some(k => (COST_KEYS as string[]).includes(k))
    if (reload && !mayLeave()) return
    setImporting(true); setSaved(false); setSaveError(null); setImportError(null)
    try {
      const { failed, reason } = await writeSettings(Object.entries(importPreview))
      const applied = Object.fromEntries(Object.entries(importPreview).filter(([k]) => !failed.includes(k) && isSavableKey(k)))
      setSettings(s => ({ ...s, ...(applied as Partial<FullSettings>) }))
      setStored(s => ({ ...s, ...(applied as Partial<FullSettings>) }))
      applyShopSettingsToDevice(applied)
      setImportPreview(null)
      if (failed.length) { setImportError(`นำเข้าไม่สำเร็จ ${failed.length} รายการ (${reason}): ${failed.join(', ')}`); return }
      if (reload) { window.location.reload(); return }
      markSaved()
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch {
      setImportError('นำเข้าไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setImporting(false)
    }
  }

  const set = (k: keyof FullSettings) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setSettings(s => ({ ...s, [k]: e.target.value }))

  const secretElsewhere = (
    <div style={{ ...inputStyle, color: 'var(--site-sec)', fontSize: 12, lineHeight: 1.5 }}>
      ตั้งค่าที่อื่น — token เป็นข้อมูลลับ จึงไม่แสดงและแก้ไขในหน้านี้
    </div>
  )

  const toggle = (k: keyof FullSettings) => (v: boolean) =>
    setSettings(s => ({ ...s, [k]: v ? 'true' : 'false' }))

  const isOn = (k: keyof FullSettings) => settings[k] === 'true'

  // open_days as string[]
  let openDays: string[] = []
  try { openDays = JSON.parse(settings.open_days || '[]') } catch { openDays = [] }
  const toggleDay = (d: string) => {
    const next = openDays.includes(d) ? openDays.filter(x => x !== d) : [...openDays, d]
    setSettings(s => ({ ...s, open_days: JSON.stringify(next) }))
  }

  // payment_banks as PaymentBank[]
  let payBanks: PaymentBank[] = []
  try { payBanks = JSON.parse(settings.payment_banks || '[]') } catch { payBanks = [] }
  const updateBanks = (next: PaymentBank[]) =>
    setSettings(s => ({ ...s, payment_banks: JSON.stringify(next) }))

  if (loading) return <LoadingSpinner />

  if (loadError) return (
    <div role="alert" style={{ maxWidth: 700, padding: '20px 16px', backgroundColor: CARD, border: `1px solid ${tint(BAD, 20)}`, borderRadius: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: '1 1 120px', color: BAD, fontSize: 14, fontWeight: 600 }}>โหลดการตั้งค่าไม่สำเร็จ</div>
      <button onClick={loadSettings} style={btnStyleSm(tint(MAIN, 13), MAIN)}>ลองใหม่</button>
    </div>
  )

  return (
    <div style={{ maxWidth: 700 }}>
      <style>{`
        .settings-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .settings-grid-gps { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: flex-end; }
        @media (max-width: 560px) {
          .settings-grid-2 { grid-template-columns: 1fr; }
          .settings-grid-gps { grid-template-columns: 1fr 1fr; }
          .settings-grid-gps > button { grid-column: 1 / -1; }
        }
      `}</style>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, color: 'var(--site-sec)', lineHeight: 1.6 }}>
          ทุกอย่างที่หน้าขาย ใบเสร็จ และจอคิวใช้ อยู่ในหน้านี้ที่เดียว / ต้นทุนร้าน (ค่าแก้ว น้ำแข็ง ค่าเช่า) ย้ายไปอยู่ที่ <a href="/cafe?tab=recipe-cost" style={{ color: MAIN }}>เมนู &gt; ต้นทุนและกำไร</a>
        </div>
      </div>

      {/* ── Export / Import bar ── */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20, padding: '12px 16px', backgroundColor: CARD, borderRadius: 10, border: `1px solid ${LINE}` }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-text)' }}>สำรองข้อมูลตั้งค่า</div>
          <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 2 }}>เก็บการตั้งค่าทั้งหมดเป็นไฟล์ แล้วนำกลับมาใช้ได้</div>
        </div>
        <button onClick={exportSettings} style={btnStyleSm(tint(MAIN, 13), MAIN)}>⬇ ดาวน์โหลดไฟล์สำรอง</button>
        <button onClick={() => fileRef.current?.click()} disabled={importing || saving} style={btnStyleSm('var(--site-raised)', 'var(--site-sec)')}>⬆ ใช้ไฟล์สำรอง</button>
        <input ref={fileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportFile} />
      </div>

      {/* ── Import error ── */}
      {importError && (
        <div style={{ marginBottom: 16, padding: '10px 14px', backgroundColor: tint(BAD, 7), border: `1px solid ${tint(BAD, 20)}`, borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: BAD }}>
          {importError}
          <button onClick={() => setImportError(null)} style={{ background: 'none', border: 'none', color: BAD, cursor: 'pointer', fontSize: 18, lineHeight: 1 }}>✕</button>
        </div>
      )}

      {/* ── Import preview ── */}
      {importPreview && (
        <div style={{ marginBottom: 20, backgroundColor: CARD, border: `1px solid ${tint(MAIN, 20)}`, borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: 13, fontWeight: 700, color: MAIN }}>ตัวอย่างข้อมูลที่จะนำเข้า</span>
              <span style={{ fontSize: 12, color: 'var(--site-sec)', marginLeft: 8 }}>{Object.keys(importPreview).length} รายการ</span>
              <span style={{ fontSize: 11, color: WARN, marginLeft: 8 }}>
                ({Object.entries(importPreview).filter(([k, v]) => v !== settings[k as keyof FullSettings]).length} รายการเปลี่ยน)
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={confirmImport} disabled={importing || saving} style={{ ...btnStyleSm(MAIN, '#fff'), fontWeight: 700 }}>
                {importing ? 'กำลังบันทึก...' : '✓ ยืนยันนำเข้า'}
              </button>
              <button onClick={() => setImportPreview(null)} style={btnStyleSm('var(--site-raised)', 'var(--site-sec)')}>ยกเลิก</button>
            </div>
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', padding: '6px 0' }}>
            {Object.entries(importPreview).map(([k, v]) => {
              const changed = v !== String(settings[k as keyof FullSettings] ?? '')
              return (
                <div key={k} style={{ display: 'grid', gridTemplateColumns: '220px 1fr 50px', gap: 8, padding: '5px 16px', borderBottom: `1px solid var(--site-line)`, fontSize: 12 }}>
                  <span style={{ color: MAIN, fontFamily: 'monospace', fontSize: 11 }}>{k}</span>
                  <span style={{ color: changed ? 'var(--site-text)' : 'var(--site-sec)', wordBreak: 'break-all' }}>{v || '(ว่าง)'}</span>
                  {changed && <span style={{ color: WARN, fontSize: 10, fontWeight: 700, textAlign: 'right' }}>เปลี่ยน</span>}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 1. ข้อมูลร้าน ── */}
      <SettingSection icon="🏪" title="ข้อมูลร้าน (ขึ้นบนใบเสร็จ)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="ชื่อร้าน"><input value={settings.shop_name} onChange={set('shop_name')} style={inputStyle} placeholder="Alan Coffee & Travel" /></Field>
          <Field label="ที่อยู่">
            <textarea value={settings.shop_address} onChange={set('shop_address')} style={{ ...inputStyle, height: 56, resize: 'vertical' as const }} placeholder="บ้าน... เมือง... แขวงอัตตะปือ" />
          </Field>
          <div className="settings-grid-2">
            <Field label="เบอร์โทรศัพท์"><input value={settings.shop_phone} onChange={set('shop_phone')} style={inputStyle} placeholder="020-xxx-xxx" /></Field>
            <Field label="Line ID"><input value={settings.shop_line} onChange={set('shop_line')} style={inputStyle} placeholder="@alancoffee" /></Field>
          </div>
          <Field label="Facebook"><input value={settings.shop_facebook} onChange={set('shop_facebook')} style={inputStyle} placeholder="AlanCoffeeTravel" /></Field>
          <div style={{ fontSize: 12, color: 'var(--site-sec)', lineHeight: 1.5 }}>
            ถ้าไม่ได้ตั้ง QR ชำระเงิน ใบเสร็จจะพิมพ์ QR ของ Line หรือ Facebook แทน
          </div>
        </div>
      </SettingSection>

      {/* ── 2. ใบเสร็จ ── */}
      <SettingSection icon="🧾" title="ใบเสร็จ">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="ข้อความท้ายใบเสร็จ">
            <textarea value={settings.receipt_footer} onChange={set('receipt_footer')} rows={2} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="Thank you for visiting" />
          </Field>
          <div style={{ maxWidth: 160 }}>
            <Field label="VAT (%)">
              <input value={settings.vat_percent} onChange={set('vat_percent')} type="number" min="0" max="100" step="0.1" style={inputStyle} placeholder="0 = ไม่มี VAT" />
            </Field>
          </div>
          <div style={{ fontSize: 12, color: 'var(--site-sec)', lineHeight: 1.5 }}>
            VAT คิดรวมอยู่ในราคาแล้ว (ใบเสร็จแสดงยอด VAT แยกให้ดู ไม่บวกเพิ่ม)
          </div>
          <Field label="บิลที่มีส่วนลด: ปัดยอดสุทธิลงเป็นหลัก">
            <select value={settings.discount_round_step} onChange={set('discount_round_step')} style={{ ...inputStyle, cursor: 'pointer', maxWidth: 340 }}>
              <option value="1000">1,000 กีบ (105,000 ลด 5% = 99,000)</option>
              <option value="500">500 กีบ (105,000 ลด 5% = 99,500)</option>
            </select>
          </Field>

          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--site-text)', marginTop: 8 }}>รูปแบบใบเสร็จ (ใช้ทุกเครื่อง)</div>
          <div>
            <SettingsToggle value={isOn('receipt_show_logo')}        onChange={toggle('receipt_show_logo')}        label="ชื่อร้าน" sub="พิมพ์ชื่อร้านตัวใหญ่ที่หัวใบเสร็จ" />
            <SettingsToggle value={isOn('receipt_show_receipt_num')} onChange={toggle('receipt_show_receipt_num')} label="เลขใบเสร็จ" />
            <SettingsToggle value={isOn('receipt_show_staff')}       onChange={toggle('receipt_show_staff')}       label="ชื่อพนักงาน" sub="ชื่อคนที่ใส่ PIN เข้างานในหน้าขายตอนขาย" />
            <SettingsToggle value={isOn('receipt_show_queue_large')} onChange={toggle('receipt_show_queue_large')} label="เลขคิวตัวใหญ่" />
            <SettingsToggle value={isOn('receipt_show_item_price')}  onChange={toggle('receipt_show_item_price')}  label="ราคาต่อรายการ" />
          </div>
          <Field label="ข้อความพิเศษบรรทัดที่ 1 (เว้นว่าง = ไม่พิมพ์)">
            <input value={settings.receipt_extra_line_1} onChange={set('receipt_extra_line_1')} style={inputStyle} maxLength={48} />
          </Field>
          <Field label="ข้อความพิเศษบรรทัดที่ 2">
            <input value={settings.receipt_extra_line_2} onChange={set('receipt_extra_line_2')} style={inputStyle} maxLength={48} />
          </Field>
          <Field label={`บรรทัดว่างท้ายใบเสร็จ: ${settings.receipt_blank_lines}`}>
            <input type="range" min={1} max={10} value={parseInt(settings.receipt_blank_lines, 10) || 4}
              onChange={set('receipt_blank_lines')} style={{ width: '100%', maxWidth: 320, accentColor: MAIN }} />
          </Field>
          <div style={{ fontSize: 12, color: 'var(--site-sec)', lineHeight: 1.5 }}>
            เครื่อง POS แต่ละเครื่องจะใช้รูปแบบใหม่เมื่อเปิดหน้าขายครั้งถัดไป (ต้องต่ออินเทอร์เน็ต) / ดูตัวอย่างใบเสร็จ เครื่องพิมพ์ ขนาดกระดาษ และพิมพ์อัตโนมัติ ตั้งแยกที่แต่ละเครื่อง: หน้าขาย → ⚙️
          </div>
        </div>
      </SettingSection>

      {/* ── ส่วนลด VIP: its own page and save button (owner only, 070) ── */}
      <SettingSection icon="👑" title="ส่วนลด VIP">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13, color: 'var(--site-sec)', lineHeight: 1.6 }}>ส่วนลดที่ลูกค้า Silver / Gold / Platinum ได้อัตโนมัติตอนคิดเงิน (แก้ได้เฉพาะเจ้าของร้าน)</div>
          <Link className="cafe-tap" href="/shop/settings/loyalty" style={{ padding: '10px 18px', borderRadius: 10, border: `1px solid ${tint(MAIN, 33)}`, backgroundColor: tint(MAIN, 8), color: MAIN, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>ตั้งส่วนลด VIP →</Link>
        </div>
      </SettingSection>

      {/* ── อัตราแลกเปลี่ยน ── */}
      <SettingSection icon="💱" title="อัตราแลกเปลี่ยน">
        <CurrencySection
          rates={parseRates(settings.exchange_rates)}
          display={parseDisplayCurrencies(settings.display_currencies)}
          onRates={r => setSettings(s => ({ ...s, exchange_rates: JSON.stringify(r) }))}
          onDisplay={d => setSettings(s => ({ ...s, display_currencies: JSON.stringify(d) }))}
        />
      </SettingSection>

      {/* Not read by any screen yet (hours, email, Instagram, TH/LO names) — hidden, values kept */}
      {HIDDEN_UNTIL_FIXED && (<>
      <SettingSection icon="🏪" title="ข้อมูลร้านเพิ่มเติม">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <Field label="ชื่อร้าน TH"><input value={settings.shop_name_th} onChange={set('shop_name_th')} style={inputStyle} /></Field>
            <Field label="ชื่อร้าน LO"><input value={settings.shop_name_lo} onChange={set('shop_name_lo')} style={inputStyle} /></Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="อีเมล"><input value={settings.shop_email} onChange={set('shop_email')} type="email" style={inputStyle} placeholder="cafe@example.com" /></Field>
            <Field label="Instagram"><input value={settings.shop_instagram} onChange={set('shop_instagram')} style={inputStyle} placeholder="@alancoffee" /></Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, alignItems: 'end' }}>
            <Field label="เวลาเปิด"><input type="time" value={settings.open_time}  onChange={set('open_time')}  style={inputStyle} /></Field>
            <Field label="เวลาปิด"> <input type="time" value={settings.close_time} onChange={set('close_time')} style={inputStyle} /></Field>
            <div>
              <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 6,  }}>วันที่เปิด</div>
              <div style={{ display: 'flex', gap: 5 }}>
                {DAYS_OF_WEEK.map(d => {
                  const on = openDays.includes(d.key)
                  return (
                    <button key={d.key} type="button" onClick={() => toggleDay(d.key)} style={{
                      width: 36, height: 36, borderRadius: 8, border: `1px solid ${on ? MAIN : 'var(--site-line)'}`,
                      backgroundColor: on ? tint(MAIN, 13) : 'transparent',
                      color: on ? MAIN : 'var(--site-sec)', fontSize: 12, fontWeight: on ? 700 : 400, cursor: 'pointer',
                    }}>{d.label}</button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </SettingSection>

      {/* ── 2. การเงิน ── */}
      <SettingSection icon="💰" title="ตั้งค่าการเงิน">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="สกุลเงินหลัก">
              <select value={settings.currency_primary} onChange={set('currency_primary')} style={{ ...inputStyle, cursor: 'pointer' }}>
                <option value="LAK">LAK — กีบลาว</option>
                <option value="THB">THB — บาทไทย</option>
                <option value="USD">USD — ดอลลาร์</option>
              </select>
            </Field>
            <Field label="สกุลเงินรอง">
              <select value={settings.currency_secondary} onChange={set('currency_secondary')} style={{ ...inputStyle, cursor: 'pointer' }}>
                <option value="">— ไม่มี —</option>
                <option value="LAK">LAK — กีบลาว</option>
                <option value="THB">THB — บาทไทย</option>
                <option value="USD">USD — ดอลลาร์</option>
              </select>
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 140px', gap: 10 }}>
            <Field label="Service Charge (%)">
              <input value={settings.service_charge_percent} onChange={set('service_charge_percent')} type="number" min="0" max="100" step="0.1" style={inputStyle} placeholder="0 = ไม่มี" />
            </Field>
          </div>
        </div>
      </SettingSection>

      {/* ── 3. จอ TV ── */}
      <SettingSection icon="📺" title="ตั้งค่าจอ TV / คิว">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Queue Display Mode">
            <select value={settings.queue_display_mode} onChange={set('queue_display_mode')} style={{ ...inputStyle, cursor: 'pointer' }}>
              <option value="standard">Standard — แสดงคิวปกติ</option>
              <option value="compact">Compact — แสดงเยอะขึ้น</option>
              <option value="large">Large — ตัวใหญ่</option>
            </select>
          </Field>
          <Field label="Main Ticker Text">
            <textarea value={settings.ticker_text} onChange={set('ticker_text')} rows={3} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="ข้อความวิ่งหลัก..." />
          </Field>
        </div>
      </SettingSection>

      {/* LINE (service closed), Telegram (token unreadable) and AI toggle (no effect) are hidden until fixed */}
      {/* ── 4. แจ้งเตือน ── */}
      <SettingSection icon="🔔" title="ตั้งค่าแจ้งเตือน (Line)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ padding: '10px 12px', backgroundColor: RAISED, borderRadius: 8, fontSize: 11, color: 'var(--site-sec)', lineHeight: 1.7 }}>
            ใช้ Line Notify Token จาก <span style={{ color: MAIN }}>notify-bot.line.me</span> เพื่อรับแจ้งเตือนใน Line
          </div>
          <div>
            <SettingsToggle
              value={isOn('low_stock_alert_enabled')}
              onChange={toggle('low_stock_alert_enabled')}
              label="แจ้งเตือนสต็อกใกล้หมด"
              sub="ส่ง Line เมื่อวัตถุดิบเหลือน้อยกว่าที่ตั้งไว้ในช่อง “สั่งเพิ่มเมื่อเหลือ”"
            />
            <div style={{ marginTop: 10 }}>
              <Field label="Line Token — สต็อก">{secretElsewhere}</Field>
            </div>
          </div>
          <div>
            <SettingsToggle
              value={isOn('daily_report_enabled')}
              onChange={toggle('daily_report_enabled')}
              label="รายงานประจำวัน"
              sub="ส่งสรุปยอดขายทุกคืน 22:00"
            />
            <div style={{ marginTop: 10 }}>
              <Field label="Line Token — รายงาน">{secretElsewhere}</Field>
            </div>
          </div>
        </div>
      </SettingSection>

      {/* ── 5. Telegram ── */}
      <SettingSection icon="✈️" title="แจ้งเตือน Telegram">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ padding: '10px 12px', backgroundColor: RAISED, borderRadius: 8, fontSize: 11, color: 'var(--site-sec)', lineHeight: 1.7 }}>
            สร้าง Bot ที่ <span style={{ color: MAIN }}>@BotFather</span> → คัดลอก Token → หา Chat ID ด้วย <span style={{ color: MAIN }}>@userinfobot</span>
          </div>

          <SettingsToggle
            value={isOn('telegram_enabled')}
            onChange={toggle('telegram_enabled')}
            label="เปิดใช้งาน Telegram"
            sub="เปิด/ปิดการแจ้งเตือนทั้งหมด"
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Bot Token">{secretElsewhere}</Field>
            <Field label="Chat ID">
              <input value={settings.telegram_chat_id} onChange={set('telegram_chat_id')}
                style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 11 }} placeholder="-1001234567890" />
            </Field>
          </div>

          <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
            <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 10 }}>เลือกการแจ้งเตือน</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <SettingsToggle
                value={isOn('telegram_notify_low_stock')}
                onChange={toggle('telegram_notify_low_stock')}
                label="⚠️ สต็อกใกล้หมด"
                sub="แจ้งเตือนเมื่อวัตถุดิบเหลือน้อยกว่าที่ตั้งไว้ในช่อง “สั่งเพิ่มเมื่อเหลือ”"
              />
              <SettingsToggle
                value={isOn('telegram_notify_daily_report')}
                onChange={toggle('telegram_notify_daily_report')}
                label="📊 รายงานประจำวัน"
                sub="สรุปยอดขายทุกคืน 22:00 (เวลาลาว)"
              />
              <SettingsToggle
                value={isOn('telegram_notify_large_order')}
                onChange={toggle('telegram_notify_large_order')}
                label="🎉 ออเดอร์ใหญ่"
                sub="แจ้งเมื่อออเดอร์เกินยอดที่กำหนด"
              />
            </div>
          </div>

          {isOn('telegram_notify_large_order') && (
            <Field label="ยอดขั้นต่ำสำหรับออเดอร์ใหญ่ (LAK)">
              <MoneyInput
                value={settings.telegram_large_order_threshold}
                onChange={raw => setSettings(s => ({ ...s, telegram_large_order_threshold: raw }))}
                placeholder="500000"
                style={inputStyle}
              />
            </Field>
          )}
        </div>
      </SettingSection>

      {/* ── 6. AI Analyst ── */}
      <SettingSection icon="🤖" title="AI Analyst">
        <SettingsToggle
          value={isOn('ai_analyst_enabled')}
          onChange={toggle('ai_analyst_enabled')}
          label="เปิดใช้งาน AI Analyst"
          sub="วิเคราะห์ยอดขาย, แนะนำเมนู, คาดการณ์สต็อก"
        />
        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            'วิเคราะห์ยอดขายรายวัน / รายสัปดาห์ / รายเดือน',
            'แนะนำเมนูที่ควรโปรโมทหรือปรับราคา',
            'คาดการณ์ปริมาณวัตถุดิบที่ต้องสั่ง',
            'ตรวจจับ anomaly ยอดขายผิดปกติ',
            'รายงานเมนูที่กำไรต่ำและแนะนำการปรับต้นทุน',
          ].map(feat => (
            <div key={feat} style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: isOn('ai_analyst_enabled') ? 1 : 0.35 }}>
              <div style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: MAIN, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: 'var(--site-sec)' }}>{feat}</span>
            </div>
          ))}
        </div>
        {isOn('ai_analyst_enabled') && (
          <div style={{ marginTop: 14, padding: '10px 14px', backgroundColor: tint(MAIN, 7), border: `1px solid ${tint(MAIN, 13)}`, borderRadius: 8, fontSize: 11, color: MAIN }}>
            AI Analyst เปิดใช้งานแล้ว — ดูผลวิเคราะห์ได้ในหน้า “ภาพรวม”
          </div>
        )}
      </SettingSection>
      </>)}

      <SettingSection icon="📱" title="QR รับเงินในหน้า POS">
        <div style={{ fontSize: 12, color: 'var(--site-sec)', marginBottom: 12, lineHeight: 1.6 }}>
          POS จะทำ QR จากเลขนี้ตรงๆ ไม่ใช่ QR ที่ธนาคารออกให้ แอปธนาคารบางแอปอาจสแกนจ่ายไม่ได้ ลองสแกนด้วยมือถือก่อนใช้จริง ถ้าไม่ได้ให้เว้นว่าง แล้วใช้ป้าย QR ของธนาคาร
        </div>
        <div className="settings-grid-2">
          <Field label="เลขบัญชี"><input value={settings.qr_payment_number} onChange={set('qr_payment_number')} maxLength={40} style={inputStyle} placeholder="เลขบัญชีของร้าน" /></Field>
          <Field label="ชื่อบัญชี"><input value={settings.qr_payment_name} onChange={set('qr_payment_name')} style={inputStyle} placeholder="ALAN COFFEE" /></Field>
        </div>
      </SettingSection>

      <SettingSection icon="💳" title="วิธีชำระเงิน / ธนาคารรับโอน">
        <div style={{ fontSize: 12, color: 'var(--site-sec)', marginBottom: 12, lineHeight: 1.6 }}>
          ธนาคารที่เพิ่มจะแสดงเป็นปุ่มให้เลือกในหน้า POS เมื่อลูกค้าโอนเงิน
        </div>
        <PaymentBankEditor banks={payBanks} onUpdate={updateBanks} />
      </SettingSection>

      <SettingSection icon="📺" title="จอคิว TV">
        <Field label="ข้อความวิ่งบนจอคิว">
          <textarea value={settings.queue_ticker_text} onChange={set('queue_ticker_text')} rows={3} style={{ ...inputStyle, resize: 'vertical' as const, fontFamily: 'inherit', lineHeight: 1.6 }} placeholder="ว่างไว้ = ใช้ข้อความเริ่มต้น" />
        </Field>
      </SettingSection>

      <SettingSection icon="📍" title="ตำแหน่งร้าน (สำหรับตรวจสอบ GPS พนักงาน)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="settings-grid-gps">
            <Field label="Latitude">
              <input value={settings.shop_lat} onChange={set('shop_lat')} placeholder="18.7883" style={inputStyle} />
            </Field>
            <Field label="Longitude">
              <input value={settings.shop_lng} onChange={set('shop_lng')} placeholder="102.9979" style={inputStyle} />
            </Field>
            <button
              onClick={() => {
                if (!navigator.geolocation) return
                navigator.geolocation.getCurrentPosition(pos => {
                  setSettings(s => ({
                    ...s,
                    shop_lat: String(pos.coords.latitude),
                    shop_lng: String(pos.coords.longitude),
                  }))
                })
              }}
              style={{ padding: '9px 14px', borderRadius: 8, border: `1px solid ${tint(MAIN, 27)}`,
                cursor: 'pointer', backgroundColor: tint(MAIN, 7), color: MAIN, fontSize: 12,
                fontWeight: 600, whiteSpace: 'nowrap', marginBottom: 0 }}>
              📍 ตำแหน่งปัจจุบัน
            </button>
          </div>
          {settings.shop_lat && settings.shop_lng && (
            <div style={{ borderRadius: 10, overflow: 'hidden', border: `1px solid ${LINE}` }}>
              <iframe
                width="100%"
                height="200"
                frameBorder="0"
                style={{ display: 'block' }}
                src={`https://maps.google.com/maps?q=${settings.shop_lat},${settings.shop_lng}&z=16&output=embed`}
                allowFullScreen
              />
            </div>
          )}
          <div style={{ fontSize: 11, color: 'var(--site-sec)', lineHeight: 1.6 }}>
            พิกัดนี้จะใช้คำนวณระยะห่างเมื่อพนักงาน clock-in ถ้าห่างเกิน 200 เมตรจะแจ้งเตือน
          </div>
        </div>
      </SettingSection>


      {/* ── Save button ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 8, marginBottom: 24 }}>
        <button onClick={saveAll} disabled={saving || importing} style={{
          ...btnStyle(MAIN), fontSize: 14, padding: '12px 32px',
          boxShadow: `0 0 20px ${tint(MAIN, 13)}`,
        }}>
          {saving ? 'กำลังบันทึก...' : 'บันทึกทั้งหมด'}
        </button>
        {saved && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: OK, fontSize: 13, fontWeight: 600, animation: 'fadeIn .3s' }}>
            <span style={{ fontSize: 16 }}>✓</span> บันทึกแล้ว
          </div>
        )}
        {saveError && (
          <div role="alert" style={{ color: BAD, fontSize: 13, fontWeight: 600 }}>{saveError}</div>
        )}
      </div>

      {/* ── Quick links ── */}
      <div style={{ backgroundColor: CARD, border: `1px solid ${LINE}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 12, color: MAIN, marginBottom: 14, fontWeight: 600 }}>ลิงก์ด่วน</div>
        {[
          { href: '/pos',   label: 'หน้า POS',      sub: 'รับออเดอร์และชำระเงิน' },
          { href: '/queue', label: 'จอ TV คิว',     sub: 'แสดงคิวกำลังทำ / รับได้แล้ว' },
          { href: '/',      label: 'หน้าหลักเว็บ', sub: 'Alan Coffee & Travel' },
        ].map(link => (
          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', backgroundColor: RAISED, border: '1px solid var(--site-line)', borderRadius: 8, textDecoration: 'none', marginBottom: 8 }}>
            <div>
              <div style={{ fontSize: 14, color: MAIN, fontWeight: 600 }}>{link.label}</div>
              <div style={{ fontSize: 12, color: 'var(--site-sec)', marginTop: 2 }}>{link.sub}</div>
            </div>
            <span style={{ color: 'var(--site-sec)', fontSize: 16 }}>→</span>
          </a>
        ))}
      </div>
    </div>
  )
}
