// Server only: the homepage's client code imports lib/home-data.ts, so this is kept apart.
import { getOptionalRequestContext } from '@cloudflare/next-on-pages'
import { fetchHomeData, type HomeData } from '@/lib/home-data'

const CACHE_KEY = 'https://alancoffeetravel.com/__home-data'
const FRESH_MS = 60_000

// Asking the database takes most of the homepage's answer time, so Cloudflare keeps the last answer: a visitor gets it at
// once, and when it is over a minute old it is fetched again behind that visit. A change in /admin therefore shows from the
// second visit on. Elsewhere (next dev, next start) there is no such cache and every visit asks.
export async function homeData(): Promise<HomeData> {
  const cache = (globalThis.caches as unknown as { default?: Cache } | undefined)?.default
  const refresh = async () => {
    const { data, complete } = await fetchHomeData(AbortSignal.timeout(2500))
    if (cache && complete) {
      await cache.put(CACHE_KEY, Response.json({ savedAt: Date.now(), data }, { headers: { 'Cache-Control': 'max-age=86400' } }))
    }
    return data
  }
  const kept = await cache?.match(CACHE_KEY)
  const ctx = getOptionalRequestContext()?.ctx
  if (!kept || !ctx) return refresh()
  const { savedAt, data } = await kept.json() as { savedAt: number; data: HomeData }
  if (Date.now() - savedAt > FRESH_MS) ctx.waitUntil(refresh())
  return data
}
