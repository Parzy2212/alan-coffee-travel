'use client'

import { printErrorText } from '@/lib/print/print-error'
import type { Lang } from '@/contexts/LanguageContext'
import { useRef, useState } from 'react'
import { authClient, isNotShopStaff, NOT_SHOP_STAFF_TEXT } from '@/lib/supabase-auth'
import { BAD_MANAGER_PIN, pinWaitText } from '@/lib/employee-pin'
import type { TodayOrder } from '@/components/pos/terminal/types'

// Error text for void_order_with_approval (migration 053)
function voidErrorText(e: { message?: string; details?: string; code?: string }): string {
  const msg = e.message ?? ''
  if (isNotShopStaff(msg)) return NOT_SHOP_STAFF_TEXT
  if (msg.includes('PIN_LOCKED')) return `ใส่ PIN ผิดหลายครั้ง รอ ${pinWaitText(e.details)} แล้วลองใหม่`
  if (msg.includes('order not found')) return 'ไม่พบบิลนี้'
  if (msg.includes('another shop')) return 'บิลนี้เป็นของร้านอื่น'
  if (msg.includes('reason')) return 'กรุณาใส่เหตุผล'
  return `ยกเลิกบิลไม่สำเร็จ (${msg || 'เชื่อมต่อไม่ได้'})`
}

// Cancelling a paid bill with the manager PIN, shared by both looks
export function useVoid(order: TodayOrder, shopId: string | null, onVoided: () => void) {
  const [open,    setOpen]    = useState(false)
  const [reason,  setReason]  = useState('')
  const [pin,     setPin]     = useState('')
  const [loading, setLoading] = useState(false)
  const [errMsg,  setErrMsg]  = useState('')
  const busy = useRef(false)

  function close() {
    if (busy.current) return
    setOpen(false); setReason(''); setPin(''); setErrMsg('')
  }

  async function doVoid() {
    if (busy.current) return
    if (!shopId) { setErrMsg('ยังโหลดข้อมูลร้านไม่เสร็จ ลองใหม่อีกครั้ง'); return }
    if (!reason.trim()) { setErrMsg('กรุณาใส่เหตุผล'); return }
    if (pin.length !== 4) { setErrMsg('ใส่ PIN ผู้จัดการ 4 หลัก'); return }
    busy.current = true; setLoading(true); setErrMsg('')
    try {
      const { data, error } = await authClient.rpc('void_order_with_approval', {
        p_order_id: order.id, p_shop_id: shopId, p_manager_pin: pin, p_reason: reason.trim(),
      })
      if (error) {
        // Not paid any more (e.g. voided on another device): refresh; a voided row unmounts this dialog
        if (error.message?.includes('ORDER_NOT_PAID')) { setErrMsg('บิลนี้ไม่ได้อยู่ในสถานะชำระแล้ว'); setPin(''); onVoided(); return }
        setErrMsg(voidErrorText(error)); setPin(''); return
      }
      const result = data as { ok: boolean; error?: string }
      if (!result?.ok) { setErrMsg(BAD_MANAGER_PIN); setPin(''); return }
      busy.current = false
      close()
      onVoided()
    } catch {
      setErrMsg('ยกเลิกบิลไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  return { open, setOpen, reason, setReason, pin, setPin, loading, errMsg, close, doVoid }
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
