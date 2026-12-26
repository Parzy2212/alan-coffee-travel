// The browser's half of the visit statistics (app/api/track). Nothing here may disturb a page: what cannot be sent is
// dropped. No cookie; localStorage keeps only the day of the first visit ("new or back again") and the owner's off switch.
// Nothing is kept or sent when the browser asks not to be tracked.
import { isPrivatePath, MAX_EVENTS, MAX_PATH, MAX_TARGET, OFF_KEY, scrub, type Batch, type Kind, type StatContext, type StatEvent } from './site-stats'

const SEEN_KEY = 'alan_seen'
let queue: StatEvent[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let landing: Pick<StatContext, 'ref' | 'us' | 'um' | 'uc' | 'ret'> | null = null
let notFound = ''

function stored(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null /* private mode: nothing is remembered */ }
}

export function statsAllowed(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  return nav.doNotTrack !== '1' && !nav.globalPrivacyControl && stored(OFF_KEY) !== '1'
}

const cleanPath = (path: string) => scrub(path).replaceAll('…', '-').slice(0, MAX_PATH)
export const cleanText = (text: string) => scrub(text.replace(/https?:\/\/\S+/g, '…').replaceAll('\0', '')).slice(0, MAX_TARGET)

// only what says where the visit came from: the other site's name, never its address, and our own utm_ labels
function land(): NonNullable<typeof landing> {
  const out: NonNullable<typeof landing> = {}
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : ''
    if (host && host !== location.hostname && /^[a-z0-9.\-]{1,80}$/.test(host)) out.ref = host
  } catch { /* a referrer that is no address says nothing */ }
  const query = new URLSearchParams(location.search)
  for (const [key, name] of [['us', 'utm_source'], ['um', 'utm_medium'], ['uc', 'utm_campaign']] as const) {
    const value = query.get(name)
    if (value && /^[\p{L}\p{M}\p{N} _.\-+]{1,60}$/u.test(value) && scrub(value) === value) out[key] = value
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date())
  const firstSeen = stored(SEEN_KEY)
  out.ret = !!firstSeen && firstSeen < today
  if (!firstSeen) try { localStorage.setItem(SEEN_KEY, today) } catch { /* private mode */ }
  return out
}

function context(): StatContext {
  const lang = document.documentElement.lang
  const browserLang = (navigator.language ?? '').split('-')[0].toLowerCase()
  const net = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType
  const w = window.innerWidth
  return {
    ...(landing ??= land()),
    ...(lang === 'en' || lang === 'lo' || lang === 'th' ? { lang } : {}),
    ...(/^[a-z]{2,3}$/.test(browserLang) ? { bl: browserLang } : {}),
    w: w < 480 ? '<480' : w < 768 ? '480-767' : w < 1024 ? '768-1023' : w < 1440 ? '1024-1439' : '1440+',
    ...(net && ['slow-2g', '2g', '3g', '4g'].includes(net) ? { net } : {}),
    ...(navigator.webdriver ? { wd: true } : {}),
  }
}

export function flush() {
  clearTimeout(timer)
  timer = undefined
  while (queue.length) {
    const batch: Batch = { c: context(), e: queue.slice(0, MAX_EVENTS) }
    queue = queue.slice(MAX_EVENTS)
    const body = JSON.stringify(batch)
    let sent = false
    try { sent = !!navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' })) } catch { /* some browsers refuse this type */ }
    // statistics are never worth an error on the visitor's screen: a lost batch is only not counted
    if (!sent) void fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
  }
}

// path: for what is said about a page when the address may already be the next one
export function track(kind: Kind, extra: Omit<StatEvent, 'k' | 'p'> = {}, path?: string) {
  if (typeof window === 'undefined' || isPrivatePath(path ?? location.pathname) || !statsAllowed()) return
  landing ??= land()
  queue.push({ k: kind, p: cleanPath(path ?? location.pathname), ...extra })
  if (queue.length >= MAX_EVENTS) flush()
  else timer ??= setTimeout(flush, 1500)
}

// the "page not found" page is no page view
export function reportNotFound() {
  notFound = location.pathname
  queue = queue.filter(e => !(e.k === 'view' && e.p === cleanPath(notFound)))
  track('error', { l: '404' })
}
export const isNotFound = (path: string) => notFound === path
