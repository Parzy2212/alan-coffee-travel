'use client'

import { useState } from 'react'
import type { Customer, PosCustomer } from '@/lib/customers'
import { createCustomer, findCustomerByPhone } from '@/lib/customers'
import { msg, type Msg } from '@/lib/pos-i18n'

export interface CustomerSelectorProps {
  shopId?: string | null
  onSelect: (c: PosCustomer) => void
  onClose: () => void
}

export interface AddCustomerModalProps {
  shopId?: string | null
  onSave: (customer: Customer) => void
  onClose: () => void
  initialPhone?: string
}

export const PRESET_TAGS = ['ลูกค้าประจำ', 'VIP', 'ชอบลาเต้', 'นักท่องเที่ยว', 'ไม่ดื่มคาเฟอีน']

// Phone lookup of the POS, shared by both looks
export function useCustomerSearch() {
  const [q,         setQ]         = useState('')
  const [customers, setCustomers] = useState<PosCustomer[]>([])
  const [loading,   setLoading]   = useState(false)
  const [searched,  setSearched]  = useState(false)
  const [err,       setErr]       = useState<Msg | null>(null)

  // Full phone number only (owner decision 2026-11-18): the POS has no login, so a partial
  // search would let anyone with the public key list every customer.
  async function doSearch() {
    if (q.replace(/\D/g, '').length < 8) { setErr(msg('phoneShort')); return }
    setLoading(true); setErr(null)
    try {
      const c = await findCustomerByPhone(q)
      setCustomers(c ? [c] : [])
      setSearched(true)
    } catch (e) {
      setCustomers([]); setSearched(false)
      setErr(e instanceof Error ? { raw: e.message } : msg('searchFailed'))
    }
    setLoading(false)
  }

  function handleInput(val: string) {
    setQ(val); setSearched(false); setErr(null); setCustomers([])
  }

  return { q, customers, loading, searched, err, doSearch, handleInput }
}

export function useAddCustomer({ shopId, onSave, initialPhone = '' }: Omit<AddCustomerModalProps, 'onClose'>) {
  const [phone,    setPhone]    = useState(initialPhone)
  const [name,     setName]     = useState('')
  const [email,    setEmail]    = useState('')
  const [birthday, setBirthday] = useState('')
  const [notes,    setNotes]    = useState('')
  const [tags,     setTags]     = useState<string[]>([])
  const [saving,   setSaving]   = useState(false)
  const [err,      setErr]      = useState<Msg | null>(null)

  function toggleTag(tag: string) {
    setTags(prev => prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag])
  }

  async function handleSave() {
    if (!phone.trim()) { setErr(msg('needPhone')); return }
    if (!name.trim())  { setErr(msg('needName')); return }
    setSaving(true); setErr(null)
    try {
      const result = await createCustomer({
        phone:    phone.trim(),
        name:     name.trim(),
        email:    email.trim() || undefined,
        birthday: birthday || undefined,
        notes:    notes.trim() || undefined,
        tags:     tags.length ? tags : undefined,
        shop_id:  shopId ?? undefined,
      })
      if (result) onSave(result)
      else setErr(msg('notSaved'))
    } catch (e) {
      setErr(e instanceof Error ? { raw: e.message } : msg('wentWrong'))
    }
    setSaving(false)
  }

  return { phone, setPhone, name, setName, email, setEmail, birthday, setBirthday, notes, setNotes, tags, toggleTag, saving, err, handleSave }
}
