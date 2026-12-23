'use client'

import React, { useState, useRef, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { authClient } from '@/lib/supabase-auth'
import type { StockWarning } from '@/components/pos/OrderSuccess'
import type { PosCustomer } from '@/lib/customers'
import { TIER_META } from '@/lib/loyalty'
import { enqueueOrder } from '@/lib/offline-queue'
import type { Lang } from '@/contexts/LanguageContext'
import { BORDER_GOLD, BORDER_DEFAULT, STATE_SELECTED_BG, TEXT_4, BG_BASE, BORDER_SUBTLE, RADIUS, SHADOW_MODAL, TEXT_1, BG_CARD_ALT, FONT_MONO, TEXT_2, BG_SURFACE, STATE_SELECTED_BORDER } from '@/lib/pos-theme-tokens'
import type { Sweetness, PaymentMethod, PaymentBank } from '@/components/pos/terminal/types'
import { useIsSmall, NETWORK_TIMEOUT_MS, translateError, UUID_RE, nextOfflineQueueNumber, RED, GOLD, fmtLak, PAY_METHODS, GREEN } from '@/components/pos/terminal/helpers'

const QUICK_AMTS = [20000, 50000, 100000, 200000]

const NUMPAD_KEYS = ['7','8','9','4','5','6','1','2','3','00','0','⌫'] as const

export function ChargePopup({ subtotal, cartPayload, discount, discountCapLak, vipPct, discountReason, activeEmployeeId, shopId, selectedCustomer, isTestMode, onTestModeOff, defaultLang, onSuccess, onClose }: {
  subtotal: number
  cartPayload: { recipe_id: string; variant_id: string | null; qty: number; unit_price_lak: number; customization: string | null; sweetness: Sweetness; extra_shots: number; name?: string }[]
  discount: string
  discountReason: string
  activeEmployeeId?: string | null
  shopId: string | null
  selectedCustomer?: PosCustomer | null
  isTestMode?: boolean
  onTestModeOff?: () => void
  discountCapLak: number
  vipPct: number
  defaultLang?: Lang
  onSuccess: (queueNum: number, receipt: string, change: number, method: PaymentMethod, customer: string, table: string, discountAmt: number, received: number, discountReason: string, receiptLang: Lang, splitTransfer: number, stockWarnings: StockWarning[]) => void
  onClose: () => void
}) {
  const isSmall = useIsSmall()
  const [method,         setMethod]         = useState<PaymentMethod>('cash')
  const [receiptLang,    setReceiptLang]    = useState<Lang>(defaultLang ?? 'en')
  const [received,       setReceived]       = useState('')
  const [selectedBank,   setSelectedBank]   = useState<string | null>(null)
  const [banks,          setBanks]          = useState<PaymentBank[]>([])
  const [banksLoaded,    setBanksLoaded]    = useState(false)
  const [qrNumber,       setQrNumber]       = useState('')
  const [qrName,         setQrName]         = useState('')
  const [showExtra,      setShowExtra]      = useState(false)
  const [customer,       setCustomer]       = useState('')
  const [phone,          setPhone]          = useState('')
  const [table,          setTable]          = useState('')
  const [staffNote,      setStaffNote]      = useState('')
  const [loading,        setLoading]        = useState(false)
  const [errMsg,         setErrMsg]         = useState('')
  const [splitCash,      setSplitCash]      = useState('')
  const [splitTransfer,  setSplitTransfer]  = useState('')
  const [slipRef,        setSlipRef]        = useState('') // folded into staff_note on submit — no dedicated DB column
  const overlayRef = useRef<HTMLDivElement>(null)
  // one id per checkout: a double tap or a retry after a lost reply returns the same bill
  const clientUuid = useRef(crypto.randomUUID())
  const [mgrPin, setMgrPin] = useState('')
  const approvedDiscount = useRef(0)

  const discountAmt   = parseFloat(discount) || 0
  // the server may count a lower VIP tier than the one this screen loaded: then it asks for the PIN
  const [serverWantsPin, setServerWantsPin] = useState(false)
  const needsMgrPin   = serverWantsPin || Math.min(discountAmt, subtotal) > discountCapLak
  const finalTotal    = Math.max(subtotal - discountAmt, 0)
  const receivedNum   = received ? (parseInt(received, 10) || 0) : 0
  const splitCashNum  = parseInt(splitCash, 10)  || 0
  const splitXferNum  = parseInt(splitTransfer, 10) || 0
  const splitTotal    = splitCashNum + splitXferNum
  const changeAmt     = method === 'cash' ? receivedNum - finalTotal : method === 'split' ? splitTotal - finalTotal : 0
  // cash handed over (cash bill, or the cash part of a split bill) and the transfer part of a split bill
  const cashIn        = method === 'cash' ? receivedNum : method === 'split' ? splitCashNum : 0
  const xferIn        = method === 'split' ? splitXferNum : 0
  const cashOk =
    (method === 'cash' && received !== '' && receivedNum >= finalTotal) ||
    (method === 'qr') ||
    (method === 'transfer' && selectedBank !== null) ||
    (method === 'split' && splitTotal >= finalTotal && splitXferNum <= finalTotal)

  // Keyboard shortcuts inside ChargePopup. No dependency list on purpose: the handler is
  // re-attached after every render so Enter always confirms with what is on screen now
  // (a list of 4 values let it confirm with an older amount received).
  useEffect(() => {
    function h(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (e.ctrlKey || e.metaKey || e.altKey) return

      // Enter → confirm if ready
      if (e.key === 'Enter' && !isInput && !loading && cashOk) {
        e.preventDefault()
        confirm()
        return
      }
      // Number keys on cash tab: 1=exact, 2-5=presets
      if (!isInput && method === 'cash') {
        if (e.key === '1') { e.preventDefault(); setReceived(String(finalTotal)); return }
        if (e.key === '2') { e.preventDefault(); setReceived('20000'); return }
        if (e.key === '3') { e.preventDefault(); setReceived('50000'); return }
        if (e.key === '4') { e.preventDefault(); setReceived('100000'); return }
        if (e.key === '5') { e.preventDefault(); setReceived('200000'); return }
      }
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  })

  // Load settings when QR or transfer tab is first opened
  useEffect(() => {
    if ((method !== 'transfer' && method !== 'qr') || banksLoaded) return
    supabase.rpc('get_site_settings').then(({ data }) => {
      if (data?.payment_banks) {
        try { setBanks(JSON.parse(data.payment_banks)) } catch { setBanks([]) }
      }
      setQrNumber((data?.qr_payment_number as string) ?? '')
      setQrName((data?.qr_payment_name as string) ?? '')
      setBanksLoaded(true)
    })
  }, [method, banksLoaded])

  function pressKey(key: string) {
    if (key === '⌫') { setReceived(p => p.slice(0, -1)); return }
    if (key === '00' && received === '') return
    if (received.length >= 9) return
    setReceived(p => p + key)
  }

  const busy = useRef(false)
  async function confirm() {
    if (busy.current) return
    busy.current = true
    try {
      await submitCheckout()
    } catch {
      setErrMsg('เกิดข้อผิดพลาด ยังไม่ได้บันทึกบิล ลองใหม่อีกครั้ง'); setLoading(false)
    } finally { busy.current = false }
  }

  async function submitCheckout() {
    if (!cashOk) { setErrMsg('เงินที่รับมาไม่เพียงพอ'); return }
    setLoading(true); setErrMsg('')

    // Link order to customer: prefer pre-selected customer, fallback to name+phone entry
    let customerId: string | null = selectedCustomer?.id ?? null
    const customerName = selectedCustomer?.name ?? customer.trim()

    if (!shopId) { setErrMsg('ยังโหลดข้อมูลร้านไม่เสร็จ ลองใหม่อีกครั้ง'); setLoading(false); return }

    const sentDiscount = Math.min(discountAmt, subtotal)
    // above the cap the manager approves this bill id first (061); a replay of it later still passes
    if (needsMgrPin && approvedDiscount.current < sentDiscount) {
      if (mgrPin.length !== 4) { setErrMsg('ส่วนลดเกินเพดาน ใส่ PIN ผู้จัดการ 4 หลัก'); setLoading(false); return }
      const { data: ap, error: apErr } = await authClient.rpc('pos_discount_approve', {
        p_shop_id: shopId, p_client_uuid: clientUuid.current, p_discount_lak: sentDiscount, p_manager_pin: mgrPin,
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (apErr) {
        setErrMsg(apErr.code ? translateError(apErr.message) : 'ตรวจ PIN ไม่ได้ ต่ออินเทอร์เน็ตไม่ได้ ส่วนลดเกินเพดานต้องออนไลน์ ลองใหม่หรือลดส่วนลด')
        setLoading(false); return
      }
      const r = ap as { ok: boolean; error?: string; wait?: number }
      if (!r.ok) {
        setErrMsg(r.error === 'locked' ? `ใส่ PIN ผิดหลายครั้ง รอ ${r.wait ?? 60} วินาที` : 'PIN ผู้จัดการไม่ถูกต้อง')
        setMgrPin(''); setLoading(false); return
      }
      approvedDiscount.current = sentDiscount
    }
    const args = {
      p_client_uuid:     clientUuid.current,
      p_shop_id:         shopId,
      p_employee_id:     activeEmployeeId && UUID_RE.test(activeEmployeeId) ? activeEmployeeId : null,
      p_cart:            cartPayload.map(({ recipe_id, variant_id, qty, customization, sweetness, extra_shots }) => ({ recipe_id, variant_id, qty, customization, sweetness, extra_shots })),
      p_customer_id:     customerId,
      p_payment_method:  method,
      p_amount_received: method === 'cash' ? receivedNum : null,
      p_discount_lak:    sentDiscount,
      p_discount_reason: sentDiscount > 0 ? (discountReason || null) : null,
      p_table_number:    table || null,
      p_customer_name:   customerName || null,
      p_staff_note:      [staffNote, slipRef ? `อ้างอิง: ${slipRef}` : null].filter(Boolean).join(' · ') || null,
      p_is_test:         !!isTestMode,
      p_expected_total:  subtotal - sentDiscount,
      // each part of a split bill, as handed over; the change comes out of the cash part (059)
      ...(method === 'split' ? { p_split_cash: splitCashNum, p_split_transfer: splitXferNum } : {}),
    }

    // ── Offline: save locally, send when back online ───────────────────────────
    async function saveOffline() {
      const offlineQueue = nextOfflineQueueNumber()
      try {
        await enqueueOrder({
          fn: 'checkout_order', args: { ...args, p_created_at: new Date().toISOString(), p_queue_number: offlineQueue },
          // shown to the cashier if the server later refuses the bill (the RPC never sees this)
          summary: { items: cartPayload.map(i => ({ name: i.name ?? '', qty: i.qty, price: i.unit_price_lak, note: i.customization })), received: method === 'cash' ? receivedNum : null },
        }, clientUuid.current)
      } catch (e) {
        setErrMsg(`บันทึกบิลในเครื่องไม่สำเร็จ ห้ามรับเงิน ลองใหม่อีกครั้ง (${e instanceof Error ? e.message : String(e)})`); setLoading(false); return
      }
      window.dispatchEvent(new Event('alan:queue-changed'))
      onSuccess(offlineQueue, String(offlineQueue).padStart(3, '0'), Math.max(changeAmt, 0), method, customerName, table, sentDiscount, cashIn, discountReason, receiptLang, xferIn, [])
      setLoading(false)
    }

    // navigator.onLine stays true when WiFi is up without internet, or when a virtual adapter
    // (Hyper-V, WSL, VPN) is up, so a network failure or a timeout below also saves offline.
    // The same client_uuid makes the later replay return the bill if the server did get it.
    if (!navigator.onLine) { await saveOffline(); return }

    if (!customerId && customer.trim() && phone.trim()) {
      const { data: custData } = await authClient.rpc('upsert_customer', {
        p_phone: phone.trim(),
        p_name:  customer.trim(),
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (custData?.id) { customerId = custData.id as string; args.p_customer_id = customerId }
    }

    const { data, error, status } = await authClient.rpc('checkout_order', args).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    // status 0 = no reply (network down or timed out); 502-504 = gateway down. Not a rejected checkout.
    if (error && (status === 0 || status === 502 || status === 503 || status === 504)) { await saveOffline(); return }
    if (error) {
      if (error.message.includes('TEST_MODE_OFF')) onTestModeOff?.()
      if (error.message.includes('DISCOUNT_NEEDS_PIN')) { setServerWantsPin(true); approvedDiscount.current = 0 }
      setErrMsg(translateError(error.message)); setLoading(false); return
    }

    const result = data as { queue_number: number; change_lak: number | null; discount_lak: number; stock_warnings?: StockWarning[] }
    onSuccess(result.queue_number, String(result.queue_number).padStart(3, '0'), Math.max(result.change_lak ?? 0, 0), method, customerName, table, Number(result.discount_lak) || 0, cashIn, discountReason, receiptLang, xferIn, result.stock_warnings ?? [])
    setLoading(false)
  }

  // v2 rule: primary button is a gold outline on transparent/tinted fill, never a solid gold block —
  // "invalid" states keep a red outline instead, "not started" stays neutral outline.
  const confirmInvalid = (method === 'cash' && received !== '' && receivedNum < finalTotal)
    || (method === 'split' && splitTotal > 0 && splitTotal < finalTotal)
  const confirmEmpty = (method === 'cash' && received === '') || (method === 'transfer' && !selectedBank)
  const btnBorder = loading ? BORDER_GOLD : confirmInvalid ? `${RED}59` : confirmEmpty ? BORDER_DEFAULT : GOLD
  const btnBg     = loading ? 'rgba(201,168,76,0.10)' : confirmInvalid ? `${RED}18` : confirmEmpty ? 'transparent' : STATE_SELECTED_BG
  const btnColor  = loading ? GOLD : confirmInvalid ? RED : confirmEmpty ? TEXT_4 : GOLD

  const boxStyle: React.CSSProperties = isSmall
    ? { position: 'fixed', inset: 0, borderRadius: 0, backgroundColor: BG_BASE, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
    : { backgroundColor: BG_BASE, border: `1px solid ${BORDER_SUBTLE}`, borderRadius: RADIUS['3xl'], width: 880, maxHeight: '85dvh', display: 'flex', flexDirection: 'column', boxShadow: SHADOW_MODAL, overflow: 'hidden' }

  const inputStyleV2: React.CSSProperties = {
    width: '100%', fontFamily: 'inherit', fontSize: 13, color: TEXT_1,
    backgroundColor: BG_CARD_ALT, border: `1px solid ${BORDER_DEFAULT}`,
    borderRadius: RADIUS.md, padding: '10px 12px', outline: 'none', boxSizing: 'border-box',
  }
  const overlineV2: React.CSSProperties = {
    fontFamily: FONT_MONO, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: TEXT_2,
  }

  const showSlipRef = method === 'qr' || method === 'transfer'
  const confirmLabel = loading ? 'กำลังบันทึก...'
    : method === 'cash' && received === '' ? 'กรอกจำนวนเงิน'
    : method === 'transfer' && !selectedBank ? 'เลือกธนาคารก่อน'
    : method === 'split' && splitTotal < finalTotal ? `ขาดอีก ${(finalTotal - splitTotal).toLocaleString('en-US')} ₭`
    : showSlipRef ? 'เห็นสลิปแล้ว — ยืนยันรับเงิน'
    : `ยืนยันชำระ ${fmtLak(finalTotal)}`

  return (
    <div ref={overlayRef}
      onClick={e => { if (!isSmall && e.target === overlayRef.current && !loading) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        backgroundColor: isSmall ? BG_BASE : 'rgba(0,0,0,0.75)',
        display: 'flex', alignItems: isSmall ? 'stretch' : 'center', justifyContent: 'center',
      }}>
      <div style={boxStyle}>

        {/* ── Header ── */}
        <div style={{ padding: '16px 20px 14px', borderBottom: `1px solid ${BORDER_SUBTLE}`, backgroundColor: BG_SURFACE, flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={overlineV2}>รับชำระเงิน</div>
            <div style={{ fontSize: 30, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
              {fmtLak(finalTotal)}
            </div>
            {discountAmt > 0 && (
              <div style={{ fontSize: 11, color: TEXT_2, marginTop: 3 }}>
                ก่อนลด {fmtLak(subtotal)} · ส่วนลด {fmtLak(discountAmt)}
              </div>
            )}
          </div>
          <button onClick={onClose} disabled={loading}
            style={{ background: 'none', border: 'none', color: TEXT_2, fontSize: 26, cursor: 'pointer', lineHeight: 1, padding: '4px 8px', marginTop: -4 }}>×</button>
        </div>

        {/* ── Body: left = choose & enter, right = review & confirm ── */}
        <div style={{
          flex: 1, overflowY: 'auto',
          display: isSmall ? 'flex' : 'grid',
          flexDirection: isSmall ? 'column' : undefined,
          gridTemplateColumns: isSmall ? undefined : '1fr 1fr',
        }}>

          {/* ── LEFT: method + inputs ── */}
          <div style={{
            padding: 20, display: 'flex', flexDirection: 'column', gap: 14,
            borderRight: isSmall ? 'none' : `1px solid ${BORDER_SUBTLE}`,
            borderBottom: isSmall ? `1px solid ${BORDER_SUBTLE}` : 'none',
          }}>

            {/* Selected customer banner */}
            {selectedCustomer && (() => {
              const { color, icon, label } = TIER_META[selectedCustomer.vip_tier]
              const birthday = selectedCustomer.is_birthday_today === true
              return (
                <div style={{ padding: '10px 14px', borderRadius: RADIUS.xl, border: `1px solid ${color}44`, backgroundColor: `${color}0e` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: TEXT_1 }}>
                      {birthday ? '🎂 ' : ''}
                      {selectedCustomer.name ?? '—'}
                    </div>
                    {selectedCustomer.vip_tier !== 'regular' && (
                      <span style={{ fontSize: 11, fontWeight: 700, color, padding: '1px 7px', borderRadius: RADIUS.pill, border: `1px solid ${color}44`, backgroundColor: `${color}14` }}>
                        {icon} {label}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: TEXT_2, marginTop: 3, display: 'flex', gap: 12 }}>
                    <span>{selectedCustomer.loyalty_points.toLocaleString()} pts</span>
                    {vipPct > 0 && <span style={{ color: '#4cba7f' }}>ส่วนลด VIP {vipPct}% ถูกใช้แล้ว</span>}
                    {birthday && <span style={{ color: GOLD }}>วันเกิดวันนี้!</span>}
                  </div>
                </div>
              )
            })()}

            {/* Method selector — 2x2 grid, all 4 real methods */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {PAY_METHODS.map((m, i) => (
                <button key={m.value} onClick={() => { setMethod(m.value); setErrMsg('') }} style={{
                  padding: '14px', borderRadius: RADIUS.lg, cursor: 'pointer', textAlign: 'left',
                  border: `1px solid ${method === m.value ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                  backgroundColor: method === m.value ? STATE_SELECTED_BG : BG_CARD_ALT,
                  color: method === m.value ? GOLD : TEXT_2,
                  display: 'flex', flexDirection: 'column', gap: 3, transition: 'all .15s',
                }}>
                  <span style={{ fontSize: 14, fontWeight: method === m.value ? 600 : 500 }}>{m.icon} {m.label}</span>
                  <span style={{ fontSize: 12, color: method === m.value ? 'rgba(201,168,76,0.7)' : TEXT_2 }}>
                    F{i + 1}{method === m.value ? ' · เลือกอยู่' : ''}
                  </span>
                </button>
              ))}
            </div>

            {/* ── CASH ── */}
            {method === 'cash' && (<>
              <div style={{ backgroundColor: BG_CARD_ALT, borderRadius: RADIUS.lg, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: `1px solid ${BORDER_DEFAULT}` }}>
                <span style={overlineV2}>รับมา</span>
                <span style={{ fontSize: 28, fontWeight: 600, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', color: received ? TEXT_1 : TEXT_2 }}>
                  {received ? parseInt(received, 10).toLocaleString('en-US') + ' ₭' : '— ₭'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                {QUICK_AMTS.map(amt => (
                  <button key={amt} onClick={() => setReceived(String(amt))} style={{
                    flex: 1, height: 48, borderRadius: RADIUS.md,
                    border: `1px solid ${received === String(amt) ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                    backgroundColor: received === String(amt) ? STATE_SELECTED_BG : BG_CARD_ALT,
                    color: received === String(amt) ? GOLD : TEXT_2,
                    fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>{amt / 1000}K</button>
                ))}
                <button onClick={() => setReceived(String(Math.ceil(finalTotal)))} style={{
                  flex: 1, height: 48, borderRadius: RADIUS.md,
                  border: `1px solid ${received === String(Math.ceil(finalTotal)) && received !== '' ? STATE_SELECTED_BORDER : BORDER_DEFAULT}`,
                  backgroundColor: received === String(Math.ceil(finalTotal)) && received !== '' ? STATE_SELECTED_BG : BG_CARD_ALT,
                  color: received === String(Math.ceil(finalTotal)) && received !== '' ? GOLD : TEXT_2,
                  fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>พอดี</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {NUMPAD_KEYS.map(key => (
                  <button key={key} onClick={() => pressKey(key)} style={{
                    height: isSmall ? 64 : 54, borderRadius: RADIUS.md, border: `1px solid ${BORDER_SUBTLE}`,
                    backgroundColor: key === '⌫' ? `${RED}18` : BG_CARD_ALT,
                    color: key === '⌫' ? RED : TEXT_1,
                    fontSize: '1.4rem', fontWeight: 600, cursor: 'pointer',
                    userSelect: 'none' as const,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>{key}</button>
                ))}
              </div>

              {received !== '' && (
                <div style={{
                  padding: '12px 16px', borderRadius: RADIUS.lg,
                  backgroundColor: changeAmt >= 0 ? `${GREEN}15` : `${RED}15`,
                  border: `1px solid ${changeAmt >= 0 ? GREEN : RED}33`,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                  <span style={{ fontSize: 13, color: TEXT_2 }}>เงินทอน</span>
                  <span style={{ fontSize: 24, fontWeight: 600, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums', color: changeAmt >= 0 ? GREEN : RED }}>
                    {changeAmt >= 0 ? changeAmt.toLocaleString('en-US') + ' ₭' : '⚠ ไม่พอ'}
                  </span>
                </div>
              )}
            </>)}

            {/* ── TRANSFER: pick a bank account ── */}
            {method === 'transfer' && (
              !banksLoaded ? (
                <div style={{ padding: 28, textAlign: 'center', color: TEXT_2, fontSize: 13 }}>กำลังโหลด...</div>
              ) : banks.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.lg, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontSize: 40 }}>🏦</div>
                  <div style={{ fontSize: 13, color: TEXT_2 }}>กรุณาเพิ่มธนาคารในตั้งค่า</div>
                  <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontSize: 12, textDecoration: 'none', fontWeight: 600, marginTop: 4 }}>⚙️ ไปหน้าตั้งค่า →</a>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {banks.map(bank => (
                    <button key={bank.id} onClick={() => setSelectedBank(selectedBank === bank.id ? null : bank.id)} style={{
                      padding: '12px 16px', borderRadius: RADIUS.lg, cursor: 'pointer', textAlign: 'left',
                      border: `1px solid ${selectedBank === bank.id ? (bank.color || GOLD) : BORDER_DEFAULT}`,
                      backgroundColor: selectedBank === bank.id ? (bank.color || GOLD) + '18' : BG_CARD_ALT,
                      display: 'flex', alignItems: 'center', gap: 12, transition: 'all .15s',
                    }}>
                      <div style={{ width: 36, height: 36, borderRadius: RADIUS.md, backgroundColor: bank.color || GOLD, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>🏦</div>
                      <div style={{ flex: 1, textAlign: 'left' }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: TEXT_1 }}>{bank.name}</div>
                        <div style={{ fontSize: 12, color: TEXT_2, marginTop: 2, fontFamily: FONT_MONO }}>
                          {bank.account_number}{bank.account_name ? ' · ' + bank.account_name : ''}
                        </div>
                      </div>
                      {selectedBank === bank.id && <span style={{ fontSize: 16, color: bank.color || GOLD }}>✓</span>}
                    </button>
                  ))}
                </div>
              )
            )}

            {/* ── SPLIT ── */}
            {method === 'split' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 12, color: TEXT_2, textAlign: 'center' }}>
                  ยอดรวม <span style={{ color: GOLD, fontWeight: 700, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 6 }}>💵 เงินสด</div>
                    <input type="number" inputMode="numeric" value={splitCash}
                      onChange={e => setSplitCash(e.target.value.replace(/\D/g, ''))} placeholder="0"
                      style={{ ...inputStyleV2, fontSize: 18, fontWeight: 600, textAlign: 'right', fontFamily: FONT_MONO }} />
                  </div>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 6 }}>🏦 โอนเงิน</div>
                    <input type="number" inputMode="numeric" value={splitTransfer}
                      onChange={e => setSplitTransfer(e.target.value.replace(/\D/g, ''))} placeholder="0"
                      style={{ ...inputStyleV2, fontSize: 18, fontWeight: 600, textAlign: 'right', fontFamily: FONT_MONO }} />
                  </div>
                </div>
                {(splitCash !== '' || splitTransfer !== '') && (
                  <div style={{
                    padding: '10px 14px', borderRadius: RADIUS.lg,
                    backgroundColor: splitTotal >= finalTotal ? `${GREEN}15` : `${RED}15`,
                    border: `1px solid ${splitTotal >= finalTotal ? GREEN : RED}33`,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}>
                    <span style={{ fontSize: 12, color: TEXT_2 }}>
                      {splitXferNum > finalTotal ? 'ยอดโอนมากกว่ายอดบิล' : splitTotal > finalTotal ? `รับรวม ${splitTotal.toLocaleString('en-US')} ₭ · ทอนเงินสด` : splitTotal === finalTotal ? 'รับรวม' : 'ขาดอีก'}
                    </span>
                    <span style={{ fontSize: 20, fontWeight: 600, fontFamily: FONT_MONO, color: splitTotal >= finalTotal && splitXferNum <= finalTotal ? GREEN : RED, fontVariantNumeric: 'tabular-nums' }}>
                      {splitTotal >= finalTotal ? (splitTotal - finalTotal > 0 ? splitTotal - finalTotal : splitTotal).toLocaleString('en-US') + ' ₭' : `${(finalTotal - splitTotal).toLocaleString('en-US')} ₭`}
                    </span>
                  </div>
                )}
                <button onClick={() => { setSplitCash(String(Math.round(finalTotal / 2))); setSplitTransfer(String(Math.round(finalTotal / 2))) }} style={{
                  padding: '8px 0', borderRadius: RADIUS.md, border: `1px solid ${GOLD}44`,
                  backgroundColor: 'rgba(201,168,76,0.10)', color: GOLD, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                }}>แบ่งครึ่ง</button>
              </div>
            )}

            {/* ── QR: nothing extra on the left, code itself lives on the right ── */}
            {method === 'qr' && (
              <div style={{ fontSize: 12, color: TEXT_2, textAlign: 'center', padding: '8px 0' }}>
                คิว QR อยู่ทางขวา — ลูกค้าหันจอมาสแกนได้เลย
              </div>
            )}

            {/* ── Optional extra fields ── */}
            <div>
              <button onClick={() => setShowExtra(x => !x)} style={{
                background: 'none', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.sm,
                padding: '7px 14px', color: TEXT_2, fontSize: 12,
                cursor: 'pointer', width: '100%', textAlign: 'left',
              }}>
                {showExtra ? '▲ ซ่อน' : '⋯ เพิ่มเติม'} · ชื่อลูกค้า · เบอร์โทร · โต๊ะ · หมายเหตุ
              </button>
              {showExtra && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>ชื่อลูกค้า</div>
                      <input value={customer} onChange={e => setCustomer(e.target.value)} style={inputStyleV2} placeholder="(ไม่บังคับ)" />
                    </div>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>เบอร์โทร</div>
                      <input value={phone} onChange={e => setPhone(e.target.value)} style={inputStyleV2} placeholder="020xxxxxxx" />
                    </div>
                    <div>
                      <div style={{ ...overlineV2, marginBottom: 5 }}>โต๊ะ</div>
                      <input value={table} onChange={e => setTable(e.target.value)} style={inputStyleV2} placeholder="A1" />
                    </div>
                  </div>
                  <div>
                    <div style={{ ...overlineV2, marginBottom: 5 }}>Staff Note</div>
                    <input value={staffNote} onChange={e => setStaffNote(e.target.value)} style={inputStyleV2} placeholder="หมายเหตุสำหรับร้าน..." />
                  </div>
                </div>
              )}
            </div>

            {/* Receipt language selector */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: BG_CARD_ALT, borderRadius: RADIUS.lg, border: `1px solid ${BORDER_DEFAULT}` }}>
              <span style={overlineV2}>ภาษาใบเสร็จ / Receipt</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {(['en', 'th', 'lo'] as Lang[]).map(l => (
                  <button key={l} onClick={() => setReceiptLang(l)} style={{
                    padding: '4px 12px', borderRadius: RADIUS.sm, border: 'none',
                    backgroundColor: receiptLang === l ? 'rgba(201,168,76,0.15)' : 'transparent',
                    color: receiptLang === l ? GOLD : TEXT_2,
                    fontSize: 11, fontWeight: receiptLang === l ? 700 : 500, cursor: 'pointer',
                  }}>{l === 'en' ? 'EN' : l === 'th' ? 'ไทย' : 'ລາວ'}</button>
                ))}
              </div>
            </div>
          </div>

          {/* ── RIGHT: review + confirm ── */}
          <div style={{
            padding: 20, display: 'flex', flexDirection: 'column', gap: 14,
            background: method === 'qr' ? 'radial-gradient(90% 70% at 50% 0%, rgba(201,168,76,0.07), transparent 70%)' : undefined,
          }}>

            {method === 'qr' && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                {!banksLoaded ? (
                  <div style={{ padding: 28, color: TEXT_2, fontSize: 13 }}>กำลังโหลด...</div>
                ) : qrNumber ? (
                  <>
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrNumber)}&bgcolor=181818&color=c9a84c&margin=8`}
                      alt="QR Code" width={220} height={220}
                      style={{ borderRadius: RADIUS.xl, border: `1px solid ${'rgba(201,168,76,0.25)'}` }}
                    />
                    {qrName && <div style={{ fontSize: 13, color: TEXT_2, fontWeight: 600 }}>{qrName}</div>}
                    <div style={{ fontSize: 11, color: TEXT_2, fontFamily: FONT_MONO }}>{qrNumber}</div>
                    <div style={{ fontSize: 24, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO, fontVariantNumeric: 'tabular-nums' }}>{fmtLak(finalTotal)}</div>
                  </>
                ) : (
                  <div style={{ padding: '24px 16px', textAlign: 'center', border: `1px dashed ${BORDER_DEFAULT}`, borderRadius: RADIUS.lg, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 36 }}>📱</div>
                    <div style={{ fontSize: 13, color: TEXT_2 }}>ยังไม่ได้ตั้งค่า QR Payment</div>
                    <a href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer" style={{ color: GOLD, fontSize: 12, textDecoration: 'none', fontWeight: 600, marginTop: 4 }}>⚙️ ไปตั้งค่า →</a>
                  </div>
                )}
              </div>
            )}

            {method === 'cash' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                {received !== '' && (
                  <div style={{ fontSize: 13, color: changeAmt >= 0 ? GREEN : RED, fontFamily: FONT_MONO }}>
                    {changeAmt >= 0 ? `ทอน ${changeAmt.toLocaleString('en-US')} ₭` : 'รับเงินยังไม่พอ'}
                  </div>
                )}
              </div>
            )}

            {method === 'transfer' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                {selectedBank && (
                  <div style={{ fontSize: 13, color: TEXT_2 }}>{banks.find(b => b.id === selectedBank)?.name}</div>
                )}
              </div>
            )}

            {method === 'split' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div style={overlineV2}>สรุปยอด</div>
                <div style={{ fontSize: 32, fontWeight: 600, color: GOLD, fontFamily: FONT_MONO }}>{fmtLak(finalTotal)}</div>
                <div style={{ fontSize: 13, color: TEXT_2 }}>เงินสด {splitCashNum.toLocaleString('en-US')} · โอน {splitXferNum.toLocaleString('en-US')}</div>
              </div>
            )}

            {showSlipRef && (
              <div>
                <div style={{ ...overlineV2, marginBottom: 7 }}>เลขอ้างอิงสลิป (ไม่บังคับ)</div>
                <input value={slipRef} onChange={e => setSlipRef(e.target.value)} placeholder="เช่น 4 ตัวท้ายของเลขอ้างอิง"
                  style={{ ...inputStyleV2, fontFamily: FONT_MONO }} />
              </div>
            )}

            {needsMgrPin && approvedDiscount.current < Math.min(discountAmt, subtotal) && (
              <div>
                <div style={{ ...overlineV2, marginBottom: 7, color: '#ffb36b' }}>
                  ส่วนลด {fmtLak(Math.min(discountAmt, subtotal))} เกินเพดาน {fmtLak(discountCapLak)} · ต้องใช้ PIN ผู้จัดการ
                </div>
                <input value={mgrPin} onChange={e => setMgrPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="PIN ผู้จัดการ" type="password" inputMode="numeric" autoComplete="off" disabled={loading}
                  aria-label="PIN ผู้จัดการสำหรับส่วนลด"
                  style={{ ...inputStyleV2, fontFamily: FONT_MONO, letterSpacing: mgrPin ? '0.4em' : undefined }} />
              </div>
            )}

            {errMsg && (
              <div style={{ padding: '8px 12px', backgroundColor: `${RED}18`, border: `1px solid ${RED}33`, borderRadius: RADIUS.sm, fontSize: 13, color: '#ff8080' }}>
                {errMsg}
              </div>
            )}

            <button onClick={confirm} disabled={loading || !cashOk} style={{
              width: '100%', height: 58, borderRadius: RADIUS.lg,
              border: `1px solid ${btnBorder}`, backgroundColor: btnBg, color: btnColor,
              fontWeight: 600, fontSize: 15, letterSpacing: '0.3px',
              cursor: loading ? 'wait' : !cashOk ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit', transition: 'all .2s',
              boxShadow: !loading && cashOk ? '0 0 24px rgba(201,168,76,0.12)' : 'none',
            }}>{confirmLabel}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
