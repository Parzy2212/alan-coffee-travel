'use client'

import { useEffect } from 'react'

const RETRY_MS = 10000

// Loads again by itself until it works: a till nobody touches must not stay on old prices
export function useRetryWhile(failed: boolean, load: () => Promise<void>) {
  useEffect(() => {
    if (!failed) return
    let over = false
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(async () => { try { await load() } finally { if (!over) next() } }, RETRY_MS)
    }
    next()
    return () => { over = true; clearTimeout(timer) }
  }, [failed, load])
}
