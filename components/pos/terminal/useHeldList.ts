'use client'

import { useMemo, useState } from 'react'
import type { HeldOrder } from '@/components/pos/terminal/types'

export type HeldSort = 'recent' | 'oldest' | 'name'

export function timeUntilExpiry(expiresAt: string): { label: string; soon: boolean } {
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (ms <= 0) return { label: 'หมดอายุ', soon: true }
  const mins = Math.floor(ms / 60000)
  const hours = Math.floor(mins / 60)
  const soon = ms < 30 * 60 * 1000
  if (hours > 0) return { label: `หมดใน ${hours}ชม. ${mins % 60}น.`, soon }
  return { label: `หมดใน ${mins} นาที`, soon }
}

export function useHeldList(heldOrders: HeldOrder[]) {
  const [search, setSearch] = useState('')
  const [sort,   setSort]   = useState<HeldSort>('recent')

  const filtered = useMemo(() => {
    let list = [...heldOrders]
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(h =>
        (h.customer_name ?? '').toLowerCase().includes(q) ||
        (h.table_number  ?? '').toLowerCase().includes(q) ||
        h.cart_items.some(i => i.recipe.product_name.toLowerCase().includes(q))
      )
    }
    if (sort === 'recent')  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    if (sort === 'oldest')  list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    if (sort === 'name') {
      list.sort((a, b) => {
        const na = a.customer_name ?? a.table_number ?? ''
        const nb = b.customer_name ?? b.table_number ?? ''
        return na.localeCompare(nb, 'th')
      })
    }
    return list
  }, [heldOrders, search, sort])

  return { search, setSearch, sort, setSort, filtered }
}
