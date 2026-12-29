'use client'

import { printErrorText } from '@/lib/print/print-error'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { msg, say, type Msg } from '@/lib/pos-i18n'
import { useRef, useState } from 'react'
import { authClient, isNotShopStaff } from '@/lib/supabase-auth'
import { pinLocked } from '@/lib/employee-pin'
import type { TodayOrder } from '@/components/pos/terminal/types'

// Refusals of void_order_with_approval (migration 053)
function voidError(e: { message: string; details?: string; code?: string }): Msg {
  if (isNotShopStaff(e.message)) return msg('errSignedOut')
  if (e.message.includes('PIN_LOCKED')) return pinLocked(e.details)
  if (e.message.includes('order not found')) return msg('voidNoBill')
  if (e.message.includes('another shop')) return msg('voidOtherShop')
  if (e.message.includes('reason')) return msg('errVoidReason')
  return msg('voidFailed', { d: e.code ? { raw: e.message } : msg('errNet') })
}

// Cancelling a paid bill with the manager PIN, shared by both looks
export function useVoid(order: TodayOrder, shopId: string | null, onVoided: () => void) {
  const [open,    setOpen]    = useState(false)
  const [reason,  setReason]  = useState('')
  const [pin,     setPin]     = useState('')
  const [loading, setLoading] = useState(false)
  const [err,     setErr]     = useState<Msg | null>(null)
  const { lang } = useLang()
  const busy = useRef(false)

  function close() {
    if (busy.current) return
    setOpen(false); setReason(''); setPin(''); setErr(null)
  }

  async function doVoid() {
    if (busy.current) return
    if (!shopId) { setErr(msg('shopLoading')); return }
    if (!reason.trim()) { setErr(msg('errVoidReason')); return }
    if (pin.length !== 4) { setErr(msg('errMgrPin4')); return }
    busy.current = true; setLoading(true); setErr(null)
    try {
      const { data, error } = await authClient.rpc('void_order_with_approval', {
        p_order_id: order.id, p_shop_id: shopId, p_manager_pin: pin, p_reason: reason.trim(),
      })
      if (error) {
        // Not paid any more (e.g. voided on another device): refresh; a voided row unmounts this dialog
        if (error.message?.includes('ORDER_NOT_PAID')) { setErr(msg('voidNotPaid')); setPin(''); onVoided(); return }
        setErr(voidError(error)); setPin(''); return
      }
      const result = data as { ok: boolean; error?: string }
      if (!result?.ok) { setErr(msg('errBadMgrPin')); setPin(''); return }
      busy.current = false
      close()
      onVoided()
    } catch {
      setErr(msg('voidFailed', { d: msg('errNet') }))
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  return { open, setOpen, reason, setReason, pin, setPin, loading, errMsg: err && say(err, lang), close, doVoid }
}

export function useReprint(order: TodayOrder, onReprint: (order: TodayOrder) => Promise<void>, onError: (msg: string) => void, lang: Lang) {
  const [state, setState] = useState<'idle' | 'printing' | 'sent'>('idle')
  async function go() {
    if (state === 'printing') return
    setState('printing'); onError('')
    try {
      await onReprint(order)
      setState('sent')
      setTimeout(() => setState('idle'), 2500)
    } catch (e) {
      setState('idle')
      onError(printErrorText(e, lang))
    }
  }
  return { state, go }
}
