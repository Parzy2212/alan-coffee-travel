'use client'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { FACEBOOK_URL } from '@/lib/contact'
import { isPrivatePath, isPublicPath, type StatEvent } from '@/lib/site-stats'
import { cleanText, flush, isNotFound, statsAllowed, track } from '@/lib/track'

const IDLE = 120_000 // a phone left open on the table is not reading
const READING = 10_000 // on the screen this long counts as a person, touched or not
const TOUCH = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'mousemove'] as const

function clicked(a: HTMLAnchorElement): Omit<StatEvent, 'k' | 'p'> | 'photo' | null {
  if (a.getAttribute('href') === '#') return null // a button drawn as a link: the + and - of the map
  const url = new URL(a.href, location.href)
  if (url.protocol === 'tel:') return { l: 'phone' }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const host = url.hostname.replace(/^www\./, '')
  if (host === 'wa.me' || host === 'api.whatsapp.com') return { l: 'whatsapp' }
  if (host.includes('airbnb')) return { l: 'airbnb' }
  if (a.href === FACEBOOK_URL) return { l: 'facebook' }
  if (host === 'maps.app.goo.gl' || host === 'maps.google.com' || (host === 'google.com' && url.pathname.startsWith('/maps'))) return { l: 'map' }
  if (url.origin === location.origin) {
    const to = cleanText(url.pathname + url.hash)
    if (a.closest('nav, footer')) return { l: 'menu', t: to }
    return url.pathname === '/map' ? { l: 'map' } : null
  }
  return a.querySelector('img') ? 'photo' : { l: 'source', t: cleanText(host) }
}

// How fast the page felt, as the browser measured it (an estimate of Google's LCP, INP, CLS and TTFB).
function watchSpeed() {
  const found = { LCP: 0, INP: 0, CLS: 0, shifted: false }
  const observers: PerformanceObserver[] = []
  const watch = (type: string, read: (e: PerformanceEntry) => void) => {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return
    const o = new PerformanceObserver(list => list.getEntries().forEach(read))
    o.observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 40 } : {}) })
    observers.push(o)
  }
  watch('largest-contentful-paint', e => { found.LCP = e.startTime })
  watch('event', e => { if ((e as PerformanceEntry & { interactionId?: number }).interactionId) found.INP = Math.max(found.INP, e.duration) })
  // the worst burst of shifts (at most 1 s apart, 5 s long), as CLS is defined
  let burst = 0, begun = 0, last = 0
  watch('layout-shift', e => {
    const shift = e as PerformanceEntry & { value: number; hadRecentInput: boolean }
    found.shifted = true
    if (shift.hadRecentInput) return
    if (e.startTime - last > 1000 || e.startTime - begun > 5000) { burst = 0; begun = e.startTime }
    last = e.startTime
    burst += shift.value
    found.CLS = Math.max(found.CLS, burst)
  })
  return {
    report(path: string) {
      const ms = (v: number) => Math.min(600_000, Math.max(0, Math.round(v)))
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      if (found.LCP) track('vital', { l: 'LCP', n: ms(found.LCP) }, path)
      if (found.INP) track('vital', { l: 'INP', n: ms(found.INP) }, path)
      if (PerformanceObserver.supportedEntryTypes?.includes('layout-shift')) track('vital', { l: 'CLS', n: ms(found.CLS * 1000) }, path)
      if (nav?.responseStart) track('vital', { l: 'TTFB', n: ms(nav.responseStart) }, path)
    },
    stop: () => observers.forEach(o => o.disconnect()),
  }
}

let speedSent = false // once for each page load

// Counts visits of the public pages (lib/site-stats.ts names them). Renders nothing.
export default function SiteStats() {
  const pathname = usePathname()

  useEffect(() => {
    if (isPrivatePath(pathname) || !statsAllowed()) return
    const counted = isPublicPath(pathname) && !isNotFound(pathname)
    if (counted) track('view')

    let alive = false, since = 0, active = Date.now(), seconds = 0, deepest = 0, sentScroll = -1
    let wait: ReturnType<typeof setTimeout> | undefined
    const prove = () => { if (!alive && counted) { alive = true; track('alive') } }
    const depth = () => {
      const all = document.documentElement.scrollHeight
      if (all) deepest = Math.max(deepest, Math.min(100, Math.round((window.scrollY + window.innerHeight) / all * 100)))
    }
    const stopClock = () => {
      clearTimeout(wait)
      if (since) seconds += Math.max(0, Math.min(Date.now(), active + IDLE) - since) / 1000
      since = 0
    }
    const startClock = () => {
      if (document.visibilityState !== 'visible') return
      since = active = Date.now()
      clearTimeout(wait)
      if (!alive) wait = setTimeout(prove, READING)
    }
    const speed = !speedSent && counted ? watchSpeed() : null
    const leave = () => {
      stopClock()
      if (counted && alive) {
        depth()
        const n = Math.min(1800, Math.round(seconds))
        if (n >= 1 || deepest > sentScroll) {
          track('engage', { n, s: deepest }, pathname)
          seconds = 0
          sentScroll = deepest
        }
      }
      if (speed && !speedSent) { speedSent = true; speed.report(pathname) }
      flush()
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') leave(); else startClock() }
    const onTouch = (e: Event) => {
      // the clock was stopped by idleness: what passed until now is not reading
      if (since && Date.now() - active > IDLE) { seconds += (active + IDLE - since) / 1000; since = Date.now() }
      active = Date.now()
      if (e.isTrusted) prove()
      if (e.type === 'scroll') depth()
    }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a) return
      const what = clicked(a)
      if (what === 'photo') track('photo')
      else if (what) track('click', what)
      if (what) flush() // the click may leave the page
    }
    // only errors of our own scripts: extensions and in-app browsers add their own
    const onError = (e: ErrorEvent) => { if (e.filename?.startsWith(location.origin)) track('error', { l: 'js', t: cleanText(e.message) || 'error' }) }
    const onRejected = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof Error && e.reason.stack?.includes(location.origin)) track('error', { l: 'js', t: cleanText(e.reason.message) || e.reason.name })
    }
    const onBack = (e: PageTransitionEvent) => { if (e.persisted) { if (counted) track('view'); alive = false; startClock() } }

    startClock()
    depth()
    TOUCH.forEach(t => window.addEventListener(t, onTouch, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', onBack)
    document.addEventListener('click', onClick, true)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejected)
    return () => {
      leave() // moved to another page without a page load
      TOUCH.forEach(t => window.removeEventListener(t, onTouch))
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', onBack)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejected)
      speed?.stop()
    }
  }, [pathname])

  return null
}
