'use client'

// State and actions of the cash drawer, shared by both looks.
// PINs are checked by the 059 database functions, not here (same attempt limits as voiding a bill).

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { authClient, isNotShopStaff } from '@/lib/supabase-auth'
import { getPendingOrders, isStuck, QUEUE_CHANNEL, type OfflineOrder } from '@/lib/offline-queue'
import { isAutoPrintOn, printSlip } from '@/lib/thermal-printer'
import { PrintError, printErrorText } from '@/lib/print/print-error'
import { msg, type Msg, type PosWord } from '@/lib/pos-i18n'
import { DEPOSIT_CATEGORY, buildSummaryBlocks, fmt, type DrawerState, type Summary } from '@/lib/print/shift-summary'

export type Field = 'amount' | 'pin' | 'mgr'
export type View = 'main' | 'move' | 'count' | 'recount' | 'cancel'
export const DRAWER_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', '⌫'] as const
// stored in the database as written here
export const OUT_CATEGORIES = ['ซื้อน้ำแข็ง', 'ซื้อนม/วัตถุดิบ', 'ค่าส่งของ', DEPOSIT_CATEGORY, 'อื่นๆ']
export const IN_CATEGORIES  = ['เติมเงินทอน', 'อื่นๆ']

export function drawerErrorText(text: string): Msg {
  if (isNotShopStaff(text))                   return msg('errSignedOut')
  if (text.includes('SESSION_ALREADY_OPEN'))  return msg('errOpenAlready')
  if (text.includes('REASON_REQUIRED'))       return msg('errNeedReason')
  if (text.includes('NO_OPEN_SESSION'))       return msg('errNoOpen')
  if (text.includes('ALREADY_COUNTED'))       return msg('errCounted')
  if (text.includes('NOT_COUNTED'))           return msg('errNotCounted')
  if (text.includes('already counted'))       return msg('errNoEdit')
  if (text.includes('movement not found'))    return msg('errNoEntry')
  if (text.includes('RECEIVE_PAID_OUT'))      return msg('errFromStock')
  if (/Could not find the function public\.cash_deposit_add/.test(text)) return msg('errDepositNotReady')
  if (/fetch|network|timeout|abort/i.test(text)) return msg('errDrawerNet')
  return msg('errUnknown', { d: text })
}

export function drawerPinErrorText(r: { error?: string; wait?: number; need?: string }): Msg {
  if (r.need === 'manager')       return msg('errNotManager')
  if (r.error === 'invalid_pin')  return msg('wrongPin')
  if (r.error === 'locked')       return msg('errLocked', { n: r.wait ?? 60 })
  if (r.error === 'same_person')  return msg('errSamePerson')
  return r.error ? { raw: r.error } : msg('errFailed')
}

// a refused bill is never sent by itself, so it cannot hold up the opening
const stillSending = (bills: OfflineOrder[]) => bills.filter(o => !o.rejected)
const heldBy = (bills: OfflineOrder[]) => msg(bills.some(isStuck) ? 'errBillsStuck' : 'errBillsWaiting', { n: bills.length })
const says = (m: Msg | null, ...keys: PosWord[]) => !!m && 'key' in m && keys.includes(m.key)

export function useCashDrawer(shopId: string | null) {
  const [st,       setSt]       = useState<DrawerState | null>(null)
  const [loadErr,  setLoadErr]  = useState<Msg | null>(null)
  const [view,     setView]     = useState<View>('main')
  const [amount,   setAmount]   = useState('')
  const [pin,      setPin]      = useState('')
  const [mgrPin,   setMgrPin]   = useState('')
  const [reason,   setReason]   = useState('')
  const [note,     setNote]     = useState('')
  const [category, setCategory] = useState('')
  const [kind,     setKind]     = useState<'paid_out' | 'paid_in'>('paid_out')
  const [cancelId, setCancelId] = useState<string | null>(null)
  const [field,    setField]    = useState<Field>('amount')
  const [busy,     setBusy]     = useState(false)
  const [err,      setErr]      = useState<Msg | null>(null)
  const [summary,  setSummary]  = useState<Summary | null>(null)
  const [printMsg, setPrintMsg] = useState<Msg | null>(null)
  // about bills on this device that do not hold up the opening; stays on the opening form
  const [openNote, setOpenNote] = useState<Msg | null>(null)
  // the counter's PIN, kept only while this window is open, so the close step does not ask again
  const counterPin = useRef('')
  // blocks taps that land before `busy` re-renders the buttons as disabled
  const inFlight = useRef(false)
  const toldUnreadable = useRef(false)
  // the amount in the box was offered, not typed: the first digit begins a new one
  const offered = useRef(false)
  // one id per paid-out or paid-in entry, kept until the server says it is saved: when the answer got lost, the next try
  // carries the same id and is not saved again (123). Also after going back and typing it anew
  const entryId = useRef('')
  const shiftOpen = useRef(false)
  const lastLoad = useRef(0)

  const load = useCallback(async (): Promise<DrawerState | null> => {
    if (!shopId) { setLoadErr(msg('noShopYet')); return null }
    const mine = ++lastLoad.current
    setLoadErr(null)
    const { data, error } = await authClient.rpc('cash_session_state', { p_shop_id: shopId })
    // a later request is on its way or answered: this answer may hold the amount from before
    if (mine !== lastLoad.current) return null
    if (error) { setLoadErr(drawerErrorText(error.message)); return null }
    const s = data as DrawerState
    setSt(s); shiftOpen.current = !!s.session
    if (!s.session) { setAmount(s.carried_over != null ? String(Math.round(s.carried_over)) : ''); offered.current = s.carried_over != null }
    if (s.session?.status === 'counted') setField(f => (f === 'amount' ? (counterPin.current ? 'mgr' : 'pin') : f))
    return s
  }, [shopId])

  useEffect(() => { void load() }, [load])

  const resetInputs = useCallback((next: View, nextField: Field = 'amount') => {
    setView(next); setAmount(''); setPin(''); setMgrPin(''); setReason(''); setNote(''); setCategory('')
    setCancelId(null); setErr(null); setField(nextField)
  }, [])

  // The amount offered for opening is from before the waiting bills got in: once none waits any more, it is asked anew.
  // What the form says about the bills follows the bills: a refused one no longer waits either, but it is not in the system.
  useEffect(() => {
    // seen waiting and not refused since: those no longer on the device got in
    const waited = new Set<string>()
    const look = async () => {
      try {
        const bills = await getPendingOrders(), waiting = stillSending(bills), refused = bills.length - waiting.length
        for (const o of bills) { if (o.rejected) waited.delete(o.id); else waited.add(o.id) }
        setOpenNote(refused ? msg('openRefused', { n: refused }) : null)
        if (shiftOpen.current) { waited.clear(); return }
        if (waiting.length) {
          setErr(e => says(e, 'errBillsWaiting', 'errBillsStuck') ? heldBy(waiting) : says(e, 'openBillsSent', 'openSomeSent') ? null : e)
          return
        }
        if (!waited.size || inFlight.current) {
          setErr(e => says(e, 'errBillsWaiting', 'errBillsStuck') ? null : refused && says(e, 'openBillsSent') ? msg('openSomeSent') : e)
          return
        }
        waited.clear()
        // set before the amount is read, so that it is still there after a failed read and "try again"
        resetInputs('main'); setSt(null); setErr(msg(refused ? 'openSomeSent' : 'openBillsSent'))
        if ((await load())?.session) setErr(null)
      } catch (e) {
        console.warn('[drawer] offline queue not readable:', e)
        setOpenNote(msg('openUnread'))
      }
    }
    void look()
    window.addEventListener('alan:queue-changed', look)
    const changes = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(QUEUE_CHANNEL)
    if (changes) changes.onmessage = () => void look()
    return () => { window.removeEventListener('alan:queue-changed', look); changes?.close() }
  }, [load, resetInputs])

  // a deposit takes the PIN of a manager (141), every other entry the PIN of the person at the drawer
  const pinField: Field = category === DEPOSIT_CATEGORY ? 'mgr' : 'pin'

  // The amount and the PIN share one keypad, so they are two steps: first the amount, with no PIN box on the screen, then the
  // PIN, with the amount shown. Side by side, a PIN typed without tapping its box was added to the amount and saved.
  const amountStep = field === 'amount'
  function editAmount() { setPin(''); setMgrPin(''); setErr(null); setField('amount') }
  /** On the amount step: goes on to the PIN and says true. */
  function toPin(f: Field): boolean {
    if (!amountStep) return false
    setErr(null); setField(f)
    return true
  }

  function press(k: string) {
    const max = field === 'amount' ? 12 : 4
    const fresh = offered.current && field === 'amount' && k !== '⌫'
    if (field === 'amount') offered.current = false
    const set = field === 'amount' ? setAmount : field === 'pin' ? setPin : setMgrPin
    set(prev => {
      if (k === '⌫') return prev.slice(0, -1)
      if (field !== 'amount') return (prev + k).slice(0, max)
      const next = (fresh ? k : prev + k).replace(/^0+(?=\d)/, '')
      return next === '00' ? '0' : next.slice(0, max)
    })
  }

  // runs one drawer function; returns its jsonb on success, null after showing the error
  async function call(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    if (inFlight.current) return null
    inFlight.current = true
    setBusy(true); setErr(null)
    try {
      const { data, error } = await authClient.rpc(fn, args)
      if (error) {
        // The shift was changed on another device: what was typed for the old one must not go into the new one,
        // and the screen starts again from what the server has
        const moved = /SESSION_ALREADY_OPEN|NO_OPEN_SESSION|NOT_COUNTED|ALREADY_COUNTED|already counted/.test(error.message)
        // REASON_REQUIRED when opening: a sale came in after the amount was offered. The PIN goes too, so that
        // a second tap cannot open the shift with an amount nobody counted. The form is away until the new amount
        // is here, so that it cannot replace what is being typed.
        if (fn === 'cash_session_open' && error.message.includes('REASON_REQUIRED')) {
          resetInputs('main'); setSt(null); setErr(msg('errOpenChanged'))
        } else {
          if (moved) { resetInputs('main'); setSt(null); counterPin.current = '' }
          setErr(drawerErrorText(error.message))
        }
        if (moved || error.message.includes('REASON_REQUIRED')) void load()
        return null
      }
      const r = data as Record<string, unknown> & { ok?: boolean; error?: string; wait?: number; need?: string }
      if (r && r.ok === false) {
        setErr(drawerPinErrorText(r))
        // the remembered counter PIN may be the one refused: ask for it on screen
        setPin(''); setMgrPin(''); counterPin.current = ''
        if (fn === 'cash_session_close') setField('pin')
        return null
      }
      return r
    } catch (e) {
      setErr(drawerErrorText(e instanceof Error ? e.message : String(e)))
      return null
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  /** The cash of these bills is in the drawer, but they are not in the system: sends them, says so, and is true while there are any. */
  function holdFor(bills: OfflineOrder[]): boolean {
    if (bills.length === 0) return false
    window.dispatchEvent(new Event('alan:replay-offline-queue'))
    setErr(heldBy(bills))
    return true
  }

  async function openDrawer() {
    if (amount === '') { setErr(msg('errDrawerAmount')); return }
    // the server refuses every bill sold before an open shift
    try {
      if (holdFor(stillSending(await getPendingOrders()))) return
    } catch (e) {
      // openNote says it; a device with broken storage must still be able to open a shift
      console.warn('[drawer] offline queue not readable:', e)
    }
    if (differs && !reason.trim()) { setErr(msg('errCarried')); return }
    if (toPin('pin')) return
    if (pin.length !== 4) { setErr(msg('errPin4')); setField('pin'); return }
    const r = await call('cash_session_open', { p_shop_id: shopId, p_pin: pin, p_opening_cash: Number(amount), p_reason: differs ? reason.trim() : null })
    if (r) { resetInputs('main'); await load() }
  }

  async function saveMovement() {
    if (!amount || Number(amount) <= 0) { setErr(msg('errAmount')); setField('amount'); return }
    if (!category) { setErr(msg('errCategory')); return }
    if (category === 'อื่นๆ' && !note.trim()) { setErr(msg('errOtherDetail')); return }
    if (toPin(pinField)) return
    const usedPin = pinField === 'mgr' ? mgrPin : pin
    if (usedPin.length !== 4) { setErr(msg(pinField === 'mgr' ? 'errMgrPin4' : 'errPin4')); setField(pinField); return }
    entryId.current ||= crypto.randomUUID()
    const entry = { p_shop_id: shopId, p_pin: usedPin, p_amount: Number(amount), p_note: note.trim() || null, p_request_id: entryId.current }
    // A deposit has its own function, there only once migration 139 is: without it nothing is saved, where
    // cash_movement_add would save it and the database would book it as an expense
    const r = category === DEPOSIT_CATEGORY
      ? await call('cash_deposit_add', entry)
      : await call('cash_movement_add', { ...entry, p_kind: kind, p_category: category })
    if (!r) return
    entryId.current = ''
    resetInputs('main')
    // a repeat: always said, because this one may have been another payment
    const saved = r.saved as { amount: number; category: string } | undefined
    if (saved) setErr(msg('errSavedBefore', { a: fmt(saved.amount), c: saved.category }))
    await load()
  }

  async function cancelMovement() {
    if (!reason.trim()) { setErr(msg('errVoidReason')); return }
    if (mgrPin.length !== 4) { setErr(msg('errMgrPin4')); setField('mgr'); return }
    const r = await call('cash_movement_void', { p_shop_id: shopId, p_movement_id: cancelId, p_manager_pin: mgrPin, p_reason: reason.trim() })
    if (r) { resetInputs('main'); await load() }
  }

  async function countCash() {
    if (amount === '') { setErr(msg('errCounted0')); setField('amount'); return }
    if (toPin('pin')) return
    if (pin.length !== 4) { setErr(msg('errCounterPin')); setField('pin'); return }
    // the server would leave a bill still waiting on this device out of this shift
    try {
      if (holdFor(await getPendingOrders())) return
    } catch (e) {
      console.warn('[drawer] offline queue not readable:', e)
      // said once, then the next tap counts: a device with broken storage must still be able to close its shift
      if (!toldUnreadable.current) { toldUnreadable.current = true; setErr(msg('errBillsUnread')); return }
    }
    const usedPin = pin
    const r = await call('cash_session_count', { p_shop_id: shopId, p_pin: usedPin, p_counted: Number(amount) })
    if (r) { counterPin.current = usedPin; resetInputs('main', 'mgr'); await load() }
  }

  async function recount() {
    if (amount === '') { setErr(msg('errRecount')); setField('amount'); return }
    if (toPin('mgr')) return
    if (mgrPin.length !== 4) { setErr(msg('errMgrPin4')); setField('mgr'); return }
    const r = await call('cash_session_recount', { p_shop_id: shopId, p_manager_pin: mgrPin, p_counted: Number(amount) })
    if (r) { resetInputs('main', 'mgr'); await load() }
  }

  async function closeDrawer(alone: boolean) {
    const diff = st?.result?.difference ?? 0
    if (diff !== 0 && !reason.trim()) { setErr(msg('errDiffReason')); return }
    const staffPin = counterPin.current || pin
    if (staffPin.length !== 4) { setErr(msg('errYourPin')); setField('pin'); return }
    if (!alone && mgrPin.length !== 4) { setErr(msg('errMgrOrAlone')); setField('mgr'); return }
    const r = await call('cash_session_close', {
      p_shop_id: shopId, p_pin: staffPin, p_diff_reason: reason.trim() || null, p_manager_pin: alone ? null : mgrPin,
    })
    if (!r) return
    const s = r as unknown as Summary
    setSummary(s)
    if (isAutoPrintOn()) void printSummary(s)
    else setPrintMsg(msg('autoPrintOff'))
  }

  async function printSummary(s: Summary) {
    setPrintMsg(msg('printingNow'))
    try {
      const { data, error } = await supabase.rpc('get_site_settings')
      const shopName = (data as Record<string, string> | null)?.shop_name || 'ALAN COFFEE & TRAVEL'
      await printSlip(buildSummaryBlocks(s, shopName), 'th')
      setPrintMsg(msg(error ? 'printedNoName' : 'printedSent'))
    } catch (e) {
      setPrintMsg(e instanceof PrintError ? e.word : msg('summaryFailed', { e: printErrorText(e, 'th') }))
    }
  }

  const session  = st?.session ?? null
  const carried  = st?.carried_over ?? null
  const differs  = !session && carried !== null && amount !== '' && Number(amount) !== Math.round(carried)
  const result   = st?.result ?? null
  const sales    = st?.sales
  const moves    = st?.movements ?? []

  return {
    st, load, loadErr, view, setView, amount, pin, mgrPin, reason, setReason, note, setNote, category, setCategory, pinField, amountStep, editAmount, kind, setKind,
    cancelId, setCancelId, field, setField, busy, err, openNote, summary, printMsg, counterPin, resetInputs, press, openDrawer, saveMovement,
    cancelMovement, countCash, recount, closeDrawer, printSummary,
    session, carried, differs, result, sales, moves,
  }
}
