// Reads the coordinates out of whatever the owner pastes: a Google Maps link, a phone's "share" text, or "lat, lng".
// Never guesses: a link that only names a place gives 'no-point'.

export type MapPoint = { lat: number; lng: number }
export type MapLink =
  | ({ kind: 'point'; exact: boolean } & MapPoint) // exact=false: only the middle of the screen, not a pin
  | { kind: 'short'; url: string }                 // has to be opened by the server first
  | { kind: 'no-point'; url: string }
  | { kind: 'not-maps' }
  | { kind: 'many' }                               // more than one link or point in the text

// Whole host names, no patterns: the server opens links on these hosts only.
const MAP_HOSTS = [
  'www.google.com', 'google.com', 'maps.google.com',
  'www.google.co.th', 'google.co.th', 'maps.google.co.th',
  'www.google.la', 'google.la', 'maps.google.la',
]
const MAX_HOPS = 5

function isShort(u: URL): boolean {
  return u.hostname === 'maps.app.goo.gl' || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/'))
}

function mapsUrl(text: string): URL | null {
  let u: URL
  try { u = new URL(text) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (isShort(u)) return u
  if (!MAP_HOSTS.includes(u.hostname)) return null
  return u.hostname.startsWith('maps.') || /^\/maps(\/|$)/.test(u.pathname) ? u : null
}

export function toPoint(lat: string, lng: string): MapPoint | null {
  const NUMBER = /^-?\d{1,3}(\.\d+)?$/
  if (!NUMBER.test(lat.trim()) || !NUMBER.test(lng.trim())) return null
  const p = { lat: Number(Number(lat).toFixed(6)), lng: Number(Number(lng).toFixed(6)) }
  return Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : null
}

function pair(text: string | null | undefined): MapPoint | null {
  const m = text?.trim().match(/^(?:loc:)?\(?\s*([-\d.]+)\s*[,\s]\s*([-\d.]+)\s*\)?$/)
  return m ? toPoint(m[1], m[2]) : null
}

function decode(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch { return s }
}

function readUrl(u: URL): MapLink {
  const path = decode(u.pathname)
  // a route has a start and an end: picking one of them would be a guess
  if (/^\/maps\/dir(\/|$)/.test(path)) return { kind: 'no-point', url: u.href }
  const pin = path.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/)
  const exact = (pin && toPoint(pin[1], pin[2]))
    ?? pair(u.searchParams.get('q')) ?? pair(u.searchParams.get('query'))
    ?? pair(path.match(/^\/maps\/(?:search|place)\/([^/]+)/)?.[1])
  if (exact) return { kind: 'point', exact: true, ...exact }
  const centre = path.match(/\/@(-?[\d.]+),(-?[\d.]+)/)
  const middle = centre && toPoint(centre[1], centre[2])
  return middle ? { kind: 'point', exact: false, ...middle } : { kind: 'no-point', url: u.href }
}

export function readMapLink(text: string): MapLink {
  // a second link or point pasted behind the first one: which of the two is meant would be a guess
  if ((text.match(/(?:^|[^=])https?:\/\//gi)?.length ?? 0) > 1 || (text.match(/(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.[a-z.]+)\//gi)?.length ?? 0) > 1
    || /(?:goo\.gl|google\.[a-z.]+)\/\S*\s+\(?-?\d+\.\d+/i.test(text)) return { kind: 'many' }
  const plain = pair(text)
  if (plain) return { kind: 'point', exact: true, ...plain }
  // a phone's share text is often "Place name\nhttps://maps.app.goo.gl/…"
  const found = text.match(/https?:\/\/\S+/i)?.[0] ?? text.match(/(?:^|\s)((?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.|maps\.)?google\.[a-z.]+)\/\S*)/i)?.[1]
  const u = found ? mapsUrl(/^https?:/i.test(found) ? found.replace(/^http:/i, 'https:') : `https://${found}`) : null
  if (!u) return { kind: 'not-maps' }
  return isShort(u) ? { kind: 'short', url: u.href } : readUrl(u)
}

// Opens a short link one step at a time and checks every step, so a link can never send the server to another site.
export async function followMapLink(url: string, open: typeof fetch, signal: AbortSignal): Promise<MapLink | { kind: 'dead' }> {
  let next = mapsUrl(url)
  for (let hop = 0; next && hop < MAX_HOPS; hop++) {
    const res = await open(next.href, { redirect: 'manual', signal })
    await res.body?.cancel()
    const to = res.headers.get('location')
    if (res.status < 300 || res.status > 399 || !to) {
      if (res.status >= 500) throw new Error(`${next.hostname} answered ${res.status}`)
      if (res.status >= 400) return { kind: 'dead' }
      return isShort(next) ? { kind: 'no-point', url } : readUrl(next)
    }
    let target: URL
    try { target = new URL(to, next) } catch { return { kind: 'dead' } }
    // Google's cookie page carries the real address in "continue"; the page itself is never opened
    const inner: string = target.hostname === 'consent.google.com' ? target.searchParams.get('continue') ?? '' : target.href
    next = mapsUrl(inner)
    if (!next) return MAP_HOSTS.includes(target.hostname) ? { kind: 'no-point', url } : { kind: 'not-maps' }
    if (!isShort(next)) {
      const read = readUrl(next)
      if (read.kind === 'point') return read
    }
  }
  return next && !isShort(next) ? { kind: 'no-point', url } : { kind: 'dead' }
}
