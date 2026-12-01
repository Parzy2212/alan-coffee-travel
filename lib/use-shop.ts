'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'

export interface Shop {
  id: string
  slug: string
  name: string
  description: string | null
  phone: string | null
  email: string | null
  city: string | null
  country: string | null
  currency: string
  language: string
  timezone: string | null
  operating_hours: Record<string, { open: string; close: string; closed: boolean }> | null
  payment_methods: { cash: boolean; qr: boolean; card: boolean; transfer: boolean } | null
}

// allowManager: only for the pages the owner opened to managers (team view + employees/PINs,
// decided 2026-12-01). Every other caller stays owner-only.
export function useShop(allowManager = false) {
  const { user } = useAuth()
  const [shop, setShop] = useState<Shop | null>(null)
  const [shopId, setShopId] = useState<string | null>(null)
  const [role, setRole] = useState<'owner' | 'manager' | null>(null)
  const [loading, setLoading] = useState(true)
  // set when the lookup itself failed, so "not an owner" (shopId null, no error) can be told apart
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    let cancelled = false

    async function load() {
      const { authClient } = await import('@/lib/supabase-auth')

      const { data: rows, error: suErr } = await authClient
        .from('shop_users')
        .select('shop_id, role, active')
        .eq('user_id', user!.id)
        .in('role', allowManager ? ['owner', 'manager'] : ['owner'])

      if (cancelled) return
      if (suErr) { setError(`โหลดข้อมูลร้านไม่ได้ ตรวจอินเทอร์เน็ตแล้วโหลดหน้าใหม่ (${suErr.message})`); setLoading(false); return }
      // owner rows count even when switched off (as before 2026-12-01); manager rows only while active
      const picked = ((rows ?? []) as { shop_id: string; role: string; active: boolean }[])
        .filter(r => r.role === 'owner' || r.active)
      if (new Set(picked.map(r => r.shop_id)).size > 1) {
        setError('บัญชีนี้เป็นเจ้าของหรือผู้จัดการมากกว่าหนึ่งร้าน (เช่น เคยเปิดร้านของตัวเองตอนสมัคร แล้วรับคำเชิญร้านอื่น) ระบบยังเลือกร้านให้ไม่ได้ แจ้งเจ้าของร้านเพื่อปิดร้านที่ไม่ได้ใช้')
        setLoading(false); return
      }
      const su = picked[0]
      if (!su) { setLoading(false); return }

      setShopId(su.shop_id)
      setRole(su.role === 'owner' ? 'owner' : 'manager')

      const { data: s, error: shopErr } = await authClient
        .from('shops')
        .select('id, slug, name, description, phone, email, city, country, currency, language, timezone, operating_hours, payment_methods')
        .eq('id', su.shop_id)
        .maybeSingle()

      if (!cancelled) {
        if (shopErr) setError(`โหลดข้อมูลร้านไม่ได้ ตรวจอินเทอร์เน็ตแล้วโหลดหน้าใหม่ (${shopErr.message})`)
        setShop((s as Shop) ?? null)
        setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
  }, [user, allowManager])

  return { shop, shopId, role, loading, error, setShop }
}
