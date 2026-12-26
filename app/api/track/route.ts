import { getOptionalRequestContext } from '@cloudflare/next-on-pages'
import { createClient } from '@supabase/supabase-js'
import { clientScope } from '@/lib/client-scope'
import { parseUserAgent } from '@/lib/user-agent-parser'
import { areaOfPath, browserOf, deviceOf, isBot, MAX_BODY, readBatch } from '@/lib/site-stats'

// The only place visit statistics are written (migration 137). Nobody's browser can call the database function.
// The address of the visitor is passed on only to be hashed with a random salt that changes every day: it is not stored.
export const runtime = 'edge'

const done = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

// a page of another site can send here too: only our own pages may
function fromOurPage(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  try {
    return new URL(request.headers.get('origin') ?? '').host === request.headers.get('host')
  } catch {
    return false // no Origin, or "null"
  }
}

// What Cloudflare says about the request itself comes first: city and region headers are the visitor's own unless a
// setting in Cloudflare overwrites them.
function place(request: Request) {
  const cf = getOptionalRequestContext()?.cf
  const read = (header: string, fromCf: unknown) => {
    if (cf) return typeof fromCf === 'string' ? fromCf.slice(0, 60) || undefined : undefined
    let value = request.headers.get(header) ?? ''
    // header values arrive as Latin-1 bytes of UTF-8 text
    if (/[\u0080-\u00ff]/.test(value)) value = new TextDecoder().decode(Uint8Array.from(value, c => c.charCodeAt(0)))
    return value.slice(0, 60) || undefined
  }
  const country = read('cf-ipcountry', cf?.country)
  return { cc: country && /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : undefined, rg: read('cf-region', cf?.region), city: read('cf-ipcity', cf?.city) }
}

export async function POST(request: Request) {
  if (request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1') return done(204)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return done(415)
  if (!fromOurPage(request)) return done(403)
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return done(413)
  let body: unknown
  try {
    const sent = await request.text()
    if (sent.length > MAX_BODY) return done(413)
    body = JSON.parse(sent)
  } catch {
    return done(400)
  }
  const batch = readBatch(body)
  if (!batch) return done(400)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('track: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set')
    return done(503)
  }
  const userAgent = request.headers.get('user-agent') ?? ''
  const { wd, ...context } = batch.c
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data, error } = await supabase.rpc('site_stats_add', {
    p_ip: clientScope(request),
    p_ua: userAgent.slice(0, 400),
    p_bot: wd === true || isBot(userAgent),
    p_info: { ...context, ...place(request), dev: deviceOf(userAgent), br: browserOf(userAgent), os: parseUserAgent(userAgent).os },
    p_events: batch.e.map(e => ({ ...e, a: areaOfPath(e.p) })),
  })
  if (error) {
    console.error('site_stats_add failed:', error.code, error.message)
    return done(503)
  }
  if (data === 'ok' || data === 'bot') return done(204)
  if (data === 'limited' || data === 'full') return done(429)
  console.error('site_stats_add: unknown answer', data)
  return done(503)
}
