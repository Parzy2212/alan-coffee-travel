'use client'

import { useMemo, useState } from 'react'
import { fmtTime } from '@/components/pos/terminal/helpers'
import type { HeldOrder } from '@/components/pos/terminal/types'

export type HeldSort = 'recent' | 'oldest' | 'name'

// probably forgotten, or a table that left: worth a look, never hidden
export const heldLong = (createdAt: string) => Date.now() - new Date(createdAt).getTime() > 4 * 3600_000

// the time, with the day when it was not today
export function heldWhen(iso: string): string {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString() ? fmtTime(iso) : `${d.getDate()}/${d.getMonth() + 1} ${fmtTime(iso)}`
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
