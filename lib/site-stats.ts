// What the website counts about its visitors (migration 137). Shared by the browser (lib/track.ts) and the server
// (app/api/track): no imports, so scripts/test-site-stats.mjs can check the rules on their own.

// Only these are counted. A new folder in app/ must be put here or in PRIVATE (the test fails until it is).
const PUBLIC = ['', 'destinations', 'history', 'food', 'map', 'about', 'contact', 'experiences', 'guides', 'become-a-guide']
export const PRIVATE = ['accept-invite', 'account', 'admin', 'api', 'cafe', 'dashboard', 'forgot-password', 'login', 'onboarding',
  'owner', 'pos', 'pos-product', 'queue', 'shop', 'signup', 'staff']

const first = (path: string) => path.split('/')[1] ?? ''
export const isPublicPath = (path: string) => PUBLIC.includes(first(path))
// a mistyped address is no page of ours, but the visitor is one: it is reported as "not found"
// (in any spelling: /Staff/verify/… does not exist, but carries a real invitation code)
export const isPrivatePath = (path: string) => PRIVATE.includes(first(path).toLowerCase())

// Each part of the business reads its own numbers. 'stays' (rooms) and 'cafe' come later: add the path here and one row
// to site_areas in a new migration.
export const AREAS = ['travel'] as const
export type Area = (typeof AREAS)[number]
export const areaOfPath: (path: string) => Area = () => 'travel'

export const OFF_KEY = 'alan_stats_off' // "do not count this device", set in /admin

export const MAX_BODY = 6000
export const MAX_EVENTS = 20
export const MAX_PATH = 160
export const MAX_TARGET = 120

export type Kind = 'view' | 'alive' | 'engage' | 'click' | 'form' | 'photo' | 'pin' | 'lang' | 'vital' | 'error'
export type StatEvent = { k: Kind; p: string; l?: string; t?: string; n?: number; s?: number }
export type StatContext = {
  ref?: string; us?: string; um?: string; uc?: string // where the visit came from
  lang?: string; bl?: string; w?: string; net?: string; ret?: boolean; wd?: boolean
}
export type Batch = { c: StatContext; e: StatEvent[] }

export const CONTACTS = ['whatsapp', 'phone', 'facebook'] as const
export const CLICKS = [...CONTACTS, 'airbnb', 'map', 'source', 'menu'] as const
export const VITALS = ['LCP', 'INP', 'CLS', 'TTFB'] as const // CLS is sent times 1000
export const WIDTHS = ['<480', '480-767', '768-1023', '1024-1439', '1440+'] as const

export const PATH = /^\/[A-Za-z0-9\-._~%!$&'()*+,;=:/]*$/
const HOST = /^[a-z0-9.\-]{1,80}$/
const WORD = /^[\p{L}\p{M}\p{N} _.\-+]{1,60}$/u
// e-mail addresses and long numbers (a phone number typed into an address or an error text) are not kept
export const scrub = (text: string) => text.replace(/[^\s/?=&]+(@|%40)[^\s/?=&]+/gi, '…').replace(/\d[\d\s\-]{5,}\d/g, '…')

const only = (o: object, keys: string[]) => Object.keys(o).every(k => keys.includes(k))
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const whole = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max
const oneOf = (v: unknown, list: readonly string[]) => typeof v === 'string' && list.includes(v)
const text = (v: unknown) => typeof v === 'string' && v.length >= 1 && v.length <= MAX_TARGET && !v.includes('\0') && scrub(v) === v

// What each kind of event may carry besides k and p; anything else refuses the whole batch.
const SHAPES: Record<Kind, Record<string, (v: unknown) => boolean>> = {
  view: {}, alive: {},
  engage: { n: v => whole(v, 1800), s: v => whole(v, 100) },
  click: { l: v => oneOf(v, CLICKS), t: v => v === undefined || text(v) },
  form: { l: v => oneOf(v, ['open', 'sent']) },
  photo: { t: v => v === undefined || text(v) },
  pin: { t: v => v === undefined || text(v) },
  lang: { l: v => oneOf(v, ['en', 'lo', 'th']) },
  vital: { l: v => oneOf(v, VITALS), n: v => whole(v, 600_000) },
  error: { l: v => oneOf(v, ['404', 'js']), t: v => v === undefined || text(v) },
}
const CONTEXT: Record<keyof StatContext, (v: unknown) => boolean> = {
  ref: v => typeof v === 'string' && HOST.test(v),
  us: v => typeof v === 'string' && WORD.test(v) && scrub(v) === v,
  um: v => typeof v === 'string' && WORD.test(v) && scrub(v) === v,
  uc: v => typeof v === 'string' && WORD.test(v) && scrub(v) === v,
  lang: v => oneOf(v, ['en', 'lo', 'th']),
  bl: v => typeof v === 'string' && /^[a-z]{2,3}$/.test(v),
  w: v => oneOf(v, WIDTHS),
  net: v => oneOf(v, ['slow-2g', '2g', '3g', '4g']),
  ret: v => typeof v === 'boolean',
  wd: v => typeof v === 'boolean',
}

function isEvent(e: unknown): e is StatEvent {
  if (!isObject(e) || typeof e.k !== 'string' || !Object.hasOwn(SHAPES, e.k)) return false
  if (typeof e.p !== 'string' || e.p.length > MAX_PATH || !PATH.test(e.p) || scrub(e.p) !== e.p) return false
  if (isPrivatePath(e.p) || (e.k !== 'error' && !isPublicPath(e.p))) return false
  const shape = SHAPES[e.k as Kind]
  return only(e, ['k', 'p', ...Object.keys(shape)]) && Object.entries(shape).every(([key, ok]) => ok(e[key]))
}

export function readBatch(body: unknown): Batch | null {
  if (!isObject(body) || !only(body, ['c', 'e']) || !isObject(body.c) || !Array.isArray(body.e)) return null
  if (body.e.length < 1 || body.e.length > MAX_EVENTS || !body.e.every(isEvent)) return null
  const c = body.c
  if (!Object.entries(c).every(([k, v]) => Object.hasOwn(CONTEXT, k) && CONTEXT[k as keyof StatContext](v))) return null
  return { c: c as StatContext, e: body.e }
}

// Programs that say what they are. One that pretends to be a browser and never touches the page is set apart when the
// numbers are read (a visit with nothing but views).
const BOT = /(?<!cu)bot\b|bot[\/;_-]|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|curl\/|wget|python|httpclient|http-client|node-fetch|axios|undici|monitor|pingdom|uptime|preview/i
export const isBot = (userAgent: string) => userAgent.length < 20 || BOT.test(userAgent)

export function deviceOf(userAgent: string): 'mobile' | 'tablet' | 'desktop' {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(userAgent)) return 'tablet'
  return /Mobi|iPhone|iPod|Android/i.test(userAgent) ? 'mobile' : 'desktop'
}

export function browserOf(userAgent: string): string {
  const known: [RegExp, string][] = [
    [/FBAN|FBAV|FB_IAB/, 'Facebook app'], [/Instagram/, 'Instagram app'], [/\bLine\//, 'LINE app'], [/TikTok|musical_ly|BytedanceWebview/, 'TikTok app'],
    [/SamsungBrowser/, 'Samsung'], [/Edg(A|iOS)?\//, 'Edge'], [/OPR\/|OPiOS|Opera/, 'Opera'], [/Firefox\/|FxiOS/, 'Firefox'], [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari'],
  ]
  return known.find(([re]) => re.test(userAgent))?.[1] ?? 'อื่นๆ'
}
