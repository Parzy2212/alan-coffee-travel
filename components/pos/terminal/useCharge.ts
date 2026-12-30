'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { authClient } from '@/lib/supabase-auth'
import type { StockWarning } from '@/components/pos/OrderSuccess'
import type { PosCustomer } from '@/lib/customers'
import { enqueueOrder } from '@/lib/offline-queue'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { pinLocked } from '@/lib/employee-pin'
import { msg, say, saidOf, t, type Msg, type PosWord } from '@/lib/pos-i18n'
import { readPaySetup, savePaySetup } from '@/lib/pay-setup'
import type { Sweetness, PaymentMethod } from '@/components/pos/terminal/types'
import { forgetSending, rememberSending } from '@/components/pos/terminal/sending'
import { useRetryWhile } from '@/components/pos/terminal/useRetryWhile'
import { thisVisit, whileBillMoves } from '@/components/pos/terminal/useOneTab'
import { NETWORK_TIMEOUT_MS, serverNotReached, chargeError, UUID_RE, nextOfflineQueueNumber } from '@/components/pos/terminal/helpers'

export const QUICK_AMTS = [20000, 50000, 100000, 200000]

export type ChargeProps = {
  subtotal: number
  cartPayload: { recipe_id: string; variant_id: string | null; qty: number; unit_price_lak: number; customization: string | null; sweetness: Sweetness; extra_shots: number; name?: string }[]
  discount: string
  discountReason: string
  activeEmployeeId?: string | null
  shopId: string | null
  selectedCustomer?: PosCustomer | null
  // kept with the bill, not in this window: closing it or a reload must not lose them
  table: string
  setTable: (table: string) => void
  customer: string
  setCustomer: (name: string) => void
  isTestMode?: boolean
  online: boolean
  onTestModeOff?: () => void
  onOvernight?: () => void
  onPriceChanged?: () => void
  // an item of this bill was refused for its price before, and the new menu has not come yet
  pricesOutdated?: boolean
  discountCapLak: number
  vipPct: number
  defaultLang?: Lang
  onSuccess: (queueNum: number, receipt: string, change: number, method: PaymentMethod, customer: string, table: string, discountAmt: number, received: number, discountReason: string, receiptLang: Lang, splitTransfer: number, stockWarnings: StockWarning[], waitsHere: boolean) => void
  onClose: () => void
}

// Everything the charge popup does: money, keyboard, manager PIN, checkout and offline save.
// Both looks (ChargePopup and look/NewChargePopup) draw this same state, so they send the same bill.
export function useCharge({ subtotal, cartPayload, discount, discountCapLak, discountReason, activeEmployeeId, shopId, selectedCustomer, table, setTable, customer, setCustomer, isTestMode, online, onOvernight, onPriceChanged, pricesOutdated, onTestModeOff, defaultLang, onSuccess }: ChargeProps) {
  const { lang } = useLang()
  const [method,         setMethod]         = useState<PaymentMethod>('cash')
  const [receiptLang,    setReceiptLang]    = useState<Lang>(defaultLang ?? 'en')
  const [received,       setReceived]       = useState('')
  const [pickedBank,     setSelectedBank]   = useState<string | null>(null)
  const [paySetup,       setPaySetup]       = useState(readPaySetup)
  const [setupFresh,     setSetupFresh]     = useState(false) // loaded since this window was opened
  const [setupFailed,    setSetupFailed]    = useState(false)
  const [showExtra,      setShowExtra]      = useState(table !== '' || customer !== '')
  const [phone,          setPhone]          = useState('')
  const [staffNote,      setStaffNote]      = useState('')
  const [loading,        setLoading]        = useState(false)
  const [err,            setErr]            = useState<Msg | null>(null)
  const [splitCash,      setSplitCash]      = useState('')
  const [splitTransfer,  setSplitTransfer]  = useState('')
  const [slipRef,        setSlipRef]        = useState('') // folded into staff_note on submit — no dedicated DB column
  // one id per checkout: a double tap or a retry after a lost reply returns the same bill
  const clientUuid = useRef(crypto.randomUUID())
  const [mgrPin, setMgrPin] = useState('')
  const approvedDiscount = useRef(0)

  const discountAmt   = parseFloat(discount) || 0
  // the server may count a lower VIP tier than the one this screen loaded: then it asks for the PIN
  const [serverWantsPin, setServerWantsPin] = useState(false)
  const needsMgrPin   = serverWantsPin || Math.min(discountAmt, subtotal) > discountCapLak
  const finalTotal    = Math.max(subtotal - discountAmt, 0)
  const exact         = String(Math.ceil(finalTotal))
  const receivedNum   = received ? (parseInt(received, 10) || 0) : 0
  const splitCashNum  = parseInt(splitCash, 10)  || 0
  const splitXferNum  = parseInt(splitTransfer, 10) || 0
  const splitTotal    = splitCashNum + splitXferNum
  const changeAmt     = method === 'cash' ? receivedNum - finalTotal : method === 'split' ? splitTotal - finalTotal : 0
  // cash handed over (cash bill, or the cash part of a split bill) and the transfer part of a split bill
  const cashIn        = method === 'cash' ? receivedNum : method === 'split' ? splitCashNum : 0
  const xferIn        = method === 'split' ? splitXferNum : 0
  const byBank        = method === 'qr' || method === 'transfer' || xferIn > 0
  // The server refused the prices of this window. It keeps them until it is closed, so the same press can only be refused
  // again, or, when the internet is gone by then, be kept on this device and refused later with the money already taken.
  const [pricesRefused, setPricesRefused] = useState(!!pricesOutdated)
  const banksLoaded = paySetup !== null
  const { banks, qrNumber, qrName } = paySetup ?? { banks: [], qrNumber: '', qrName: '' }
  // Not known on this device yet: every way to pay stays open, the shop may have a printed QR
  const hasQr = !banksLoaded || qrNumber !== '', hasBank = !banksLoaded || banks.length > 0
  const canPay: Record<PaymentMethod, boolean> = { cash: true, qr: hasQr, transfer: hasBank, split: hasQr || hasBank }
  const notSet: PosWord | null = hasQr && hasBank ? null : hasQr ? 'noBank' : hasBank ? 'noQr' : 'payNotSet'
  // gone when the owner took the chosen account away meanwhile
  const paidInto = banks.find(b => b.id === pickedBank)
  const selectedBank = paidInto?.id ?? null
  const cashOk = !pricesRefused && (
    (method === 'cash' && received !== '' && receivedNum >= finalTotal) ||
    (method === 'qr' && hasQr) ||
    // settings never loaded on this device: there is no account to choose, the shop's own is on paper
    (method === 'transfer' && (selectedBank !== null || !banksLoaded)) ||
    (method === 'split' && (splitXferNum === 0 || hasQr || hasBank) && splitTotal >= finalTotal && splitXferNum <= finalTotal))

  // Keyboard shortcuts inside ChargePopup. No dependency list on purpose: the handler is
  // re-attached after every render so Enter always confirms with what is on screen now
  // (a list of 4 values let it confirm with an older amount received).
  useEffect(() => {
    function h(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (e.ctrlKey || e.metaKey || e.altKey) return
      // left open until a new day: the PIN pad lies on top and the keys are a PIN
      if (!activeEmployeeId) return

      // Enter → confirm if ready
      if (e.key === 'Enter' && !isInput && !loading && cashOk) {
        e.preventDefault()
        confirm()
        return
      }
      // Cash tab: what is typed is the money received, as on the keys on the screen
      if (!isInput && method === 'cash') {
        if (/^[0-9]$/.test(e.key)) { e.preventDefault(); pressKey(e.key); return }
        if (e.key === 'Backspace') { e.preventDefault(); pressKey('⌫'); return }
        // on a button Space presses that button
        if (e.code === 'Space' && tag !== 'BUTTON') { e.preventDefault(); pick(exact); return }
      }
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  })

  // Escape closes this window (POSClient). Not while the bill is being saved: the items would still be there to charge again
  useEffect(() => {
    if (!loading) return
    const stop = (e: KeyboardEvent) => { if (e.key === 'Escape') e.stopImmediatePropagation() }
    window.addEventListener('keydown', stop, true)
    return () => window.removeEventListener('keydown', stop, true)
  }, [loading])

  // A failed answer is not "the shop has no account"
  const loadBanks = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_site_settings')
    setSetupFailed(!!error)
    if (error) return
    setPaySetup(savePaySetup(data))
    setSetupFresh(true)
  }, [])
  // when the window opens, at once when the internet is back, and until it works
  useEffect(() => { if (!setupFresh) void loadBanks() }, [setupFresh, online, loadBanks])
  useRetryWhile(!setupFresh && setupFailed, loadBanks)

  // An amount chosen with a button is whole: the next digit begins a new amount instead of being added behind it
  const picked = useRef(false)
  function pick(amount: string) { setReceived(amount); picked.current = true }
  function pressKey(key: string) {
    const startsNew = picked.current && key !== '⌫'
    picked.current = false
    if (startsNew) { setReceived(/^0+$/.test(key) ? '' : key); return }
    if (key === '⌫') { setReceived(p => p.slice(0, -1)); return }
    if (key === '00' && received === '') return
    if (received.length >= 9) return
    setReceived(p => p + key)
  }

  // practice mode can end while a practice bill is being sent: its reply must not touch the bill on screen by then
  const onScreen = useRef(true)
  useEffect(() => { onScreen.current = true; return () => { onScreen.current = false } }, [])
  const busy = useRef(false)
  async function confirm() {
    if (busy.current) return
    busy.current = true
    const stillHere = thisVisit()
    try {
      await submitCheckout(stillHere)
    } catch (e) {
      console.error('[POS] payment failed:', e)
      if (!await stillHere()) return
      forgetSending()
      setErr(msg('payFailed')); setLoading(false)
    } finally { busy.current = false }
  }

  async function submitCheckout(stillHere: () => Promise<boolean>) {
    if (!cashOk) { setErr(msg('payCashLow')); return }
    setLoading(true); setErr(null)
    const pressedAt = new Date().toISOString()

    // Link order to customer: prefer pre-selected customer, fallback to name+phone entry
    let customerId: string | null = selectedCustomer?.id ?? null
    // what stands in the name box is who to call, also when the points go to a member
    const customerName = customer.trim() || (selectedCustomer?.name ?? '')

    if (!shopId) { setErr(msg('shopLoading')); setLoading(false); return }

    const sentDiscount = Math.min(discountAmt, subtotal)
    // above the cap the manager approves this bill id first (061); a replay of it later still passes
    if (needsMgrPin && approvedDiscount.current < sentDiscount) {
      if (mgrPin.length !== 4) { setErr(msg('errMgrPin4')); setLoading(false); return }
      const { data: ap, error: apErr } = await authClient.rpc('pos_discount_approve', {
        p_shop_id: shopId, p_client_uuid: clientUuid.current, p_discount_lak: sentDiscount, p_manager_pin: mgrPin,
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (apErr) {
        setErr(apErr.code ? chargeError(apErr.message) : msg('capPinNet'))
        setLoading(false); return
      }
      const r = ap as { ok: boolean; error?: string; wait?: number }
      if (!r.ok) {
        setErr(r.error === 'locked' ? pinLocked(r.wait) : msg('errBadMgrPin'))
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
      p_staff_note:      [staffNote, (method === 'transfer' || xferIn > 0) && paidInto ? `โอนเข้า ${paidInto.name} ${paidInto.account_number}` : null, slipRef ? `อ้างอิง: ${slipRef}` : null].filter(Boolean).join(' · ') || null,
      p_is_test:         !!isTestMode,
      p_expected_total:  subtotal - sentDiscount,
      // each part of a split bill, as handed over; the change comes out of the cash part (059)
      ...(method === 'split' ? { p_split_cash: splitCashNum, p_split_transfer: splitXferNum } : {}),
    }

    // the POS moved to another tab while the PIN was checked: that tab sells now
    if (!await stillHere()) return
    const waitingBill = () => ({
      fn: 'checkout_order', args: { ...args, p_created_at: pressedAt },
      // shown to the cashier if the server later refuses the bill (the RPC never sees this)
      summary: { items: cartPayload.map(i => ({ name: i.name ?? '', qty: i.qty, price: i.unit_price_lak, note: i.customization })), received: method === 'cash' ? receivedNum : null },
    })
    // a practice bill cannot be sent later (see saveOffline)
    if (!args.p_is_test) {
      // before it is sent: a tab that takes over now finds it, and does not offer the bill as a new one
      await whileBillMoves(async () => rememberSending({ id: clientUuid.current, payload: waitingBill() }))
      if (!await stillHere()) return
    }

    // ── Offline: save locally, send when back online ───────────────────────────
    async function saveOffline(noAnswer: boolean) {
      // sent later it would fall outside the practice window, and the server then keeps it as a real sale (060)
      if (args.p_is_test) { setErr(msg('peOnline')); setLoading(false); return }
      const offlineQueue = nextOfflineQueueNumber()
      try {
        const bill = waitingBill()
        await enqueueOrder({ ...bill, args: { ...bill.args, p_queue_number: offlineQueue } }, clientUuid.current, noAnswer)
      } catch (e) {
        forgetSending()
        setErr(msg('payNotKept', { d: saidOf(e) })); setLoading(false); return
      }
      window.dispatchEvent(new Event('alan:queue-changed'))
      if (!await stillHere()) return
      onSuccess(offlineQueue, String(offlineQueue).padStart(3, '0'), Math.max(changeAmt, 0), method, customerName, table, sentDiscount, cashIn, discountReason, receiptLang, xferIn, [], true)
      forgetSending() // after the bill is off the till: in between, another tab sends it again under the same number
      setLoading(false)
    }

    // navigator.onLine stays true when WiFi is up without internet, or when a virtual adapter
    // (Hyper-V, WSL, VPN) is up, so a network failure or a timeout below also saves offline.
    // The same client_uuid makes the later replay return the bill if the server did get it.
    if (!navigator.onLine) { await saveOffline(false); return }

    if (!customerId && customer.trim() && phone.trim()) {
      const { data: custData } = await authClient.rpc('upsert_customer', {
        p_phone: phone.trim(),
        p_name:  customer.trim(),
      }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (!await stillHere()) return
      if (custData?.id) { customerId = custData.id as string; args.p_customer_id = customerId }
    }

    const { data, error, status } = await authClient.rpc('checkout_order', args).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    if (args.p_is_test && !onScreen.current) return
    // the tab that sells now has sent this bill itself; an answer here must not empty the bill it is working on
    if (!await stillHere()) return
    if (error && serverNotReached(status)) { await saveOffline(true); return }
    if (error) {
      if (!args.p_is_test) forgetSending()
      if (error.message.includes('TEST_MODE_OFF')) onTestModeOff?.()
      if (error.message.includes('SHIFT_OVERNIGHT')) onOvernight?.()
      if (error.message.includes('PRICE_CHANGED')) { setPricesRefused(true); onPriceChanged?.() }
      if (error.message.includes('DISCOUNT_NEEDS_PIN')) { setServerWantsPin(true); approvedDiscount.current = 0 }
      setErr(chargeError(error.message)); setLoading(false); return
    }

    const result = data as { queue_number: number; change_lak: number | null; discount_lak: number; stock_warnings?: StockWarning[] }
    onSuccess(result.queue_number, String(result.queue_number).padStart(3, '0'), Math.max(result.change_lak ?? 0, 0), method, customerName, table, Number(result.discount_lak) || 0, cashIn, discountReason, receiptLang, xferIn, result.stock_warnings ?? [], false)
    if (!args.p_is_test) forgetSending() // after the bill is off the till, as above
    setLoading(false)
  }

  return {
    method, setMethod, receiptLang, setReceiptLang, received, exact, selectedBank, setSelectedBank,
    banks, banksLoaded, banksFailed: !banksLoaded && (setupFailed || !online), qrNumber, qrName, canPay, notSet, showExtra, setShowExtra, customer, setCustomer, phone,
    setPhone, table, setTable, staffNote, setStaffNote, loading, errMsg: pricesRefused ? t(online ? 'payPrice' : 'priceNoNet', lang) : err && say(err, lang), clearErr: () => setErr(null), splitCash, setSplitCash,
    splitTransfer, setSplitTransfer, slipRef, setSlipRef, mgrPin, setMgrPin, approvedDiscount, discountAmt,
    needsMgrPin, finalTotal, receivedNum, splitCashNum, splitXferNum, splitTotal, changeAmt, cashOk, pricesRefused, byBank, xferIn,
    pressKey, pick, confirm,
  }
}
