'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

// Must open with no internet after a single online visit
const OFFLINE_PAGE = '/pos'

export function PWAProvider({ children }: { children: React.ReactNode }) {
  const refreshingRef = useRef(false)
  const pathname = usePathname()

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    navigator.serviceWorker.register('/sw.js').then(reg => {
      // Listen for a new SW waiting to activate
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing
        if (!newWorker) return
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            // New version available — reload once
            if (!refreshingRef.current) {
              refreshingRef.current = true
              newWorker.postMessage({ type: 'SKIP_WAITING' })
            }
          }
        })
      })
    }).catch(() => {})

    // Reload when SW activates new version
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshingRef.current) window.location.reload()
    })

    // Listen for SW messages (e.g. replay offline queue)
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'REPLAY_OFFLINE_QUEUE') {
        window.dispatchEvent(new Event('alan:replay-offline-queue'))
      }
    })
  }, [])

  // What loaded before the service worker took over is not in its cache, and a page reached inside the app is never
  // requested as a page: name both to the worker
  useEffect(() => {
    if (pathname !== OFFLINE_PAGE || !('serviceWorker' in navigator)) return
    let left = false
    let files: PerformanceObserver | null = null
    navigator.serviceWorker.ready.then(reg => {
      if (left) return
      reg.active?.postMessage({ type: 'KEEP_PAGE', path: OFFLINE_PAGE })
      files = new PerformanceObserver(list => reg.active?.postMessage({ type: 'KEEP_FILES', urls: list.getEntries().map(e => e.name) }))
      files.observe({ type: 'resource', buffered: true })
    })
    return () => { left = true; files?.disconnect() }
  }, [pathname])

  return <>{children}</>
}
