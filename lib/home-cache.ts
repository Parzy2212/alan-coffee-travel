// Server only: the homepage's client code imports lib/home-data.ts, so this is kept apart.
import { getOptionalRequestContext } from '@cloudflare/next-on-pages'
import { fetchHomeData, type HomeData } from '@/lib/home-data'

// Raise the number when HomeData changes: a copy saved by the version before may be read for up to a day.
const CACHE_KEY = 'https://alancoffeetravel.com/__home-data-v1'
const FRESH_MS = 60_000

type Kept = { savedAt: number; data: HomeData }

// The saved copy only makes the page faster: when it cannot be read or saved, that is logged and the database answers instead.
async function readKept(cache: Cache): Promise<Kept | null> {
  try {
    const kept = await (await cache.match(CACHE_KEY))?.json() as Partial<Kept> | undefined
    if (!kept) return null
    if (typeof kept.savedAt === 'number' && kept.data) return kept as Kept
    console.error('homeData: the saved copy has another shape')
  } catch (error) {
    console.error('homeData: reading the saved copy', error)
  }
  return null
}

async function refresh(cache: Cache | undefined): Promise<HomeData> {
  const { data, complete } = await fetchHomeData(AbortSignal.timeout(2500))
  if (cache && complete) {
    try {
      await cache.put(CACHE_KEY, Response.json({ savedAt: Date.now(), data } satisfies Kept, { headers: { 'Cache-Control': 'max-age=86400' } }))
    } catch (error) {
      console.error('homeData: saving the copy', error)
    }
  }
  return data
}

// Asking the database takes most of the homepage's answer time, so Cloudflare keeps the last answer: a visitor gets it at
// once, and when it is over a minute old it is fetched again behind that visit. A change in /admin therefore shows from the
// second visit on. Elsewhere (next dev, next start) there is no such cache and every visit asks.
export async function homeData(): Promise<HomeData> {
  const cache = (globalThis.caches as unknown as { default?: Cache } | undefined)?.default
  const ctx = getOptionalRequestContext()?.ctx
  const kept = cache && ctx ? await readKept(cache) : null
  if (!kept || !ctx) return refresh(cache)
  if (Date.now() - kept.savedAt > FRESH_MS) ctx.waitUntil(refresh(cache))
  return kept.data
}
