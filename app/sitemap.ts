import type { MetadataRoute } from 'next'
import { GUIDES_OPEN } from '@/lib/open-parts'

export const dynamic = 'force-static'

const BASE_URL = 'https://alancoffeetravel.com'

// Only what is true and used: Google ignores priority and changefreq, and trusts lastmod only when it is the day the
// page really changed, which is known for places (their row) and not for the other pages.
const PAGES = ['', '/destinations', '/history', '/food', ...(GUIDES_OPEN ? ['/guides'] : []), '/map', '/about', '/contact']

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = PAGES.map(path => ({ url: `${BASE_URL}${path}` }))
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return pages

  const { supabase } = await import('@/lib/supabase')
  const { data, error } = await supabase.from('destinations').select('slug, updated_at').eq('status', 'active')
  // the build goes on (a database outage must not block a deploy), but the log says why the places are missing
  if (error) console.error('sitemap: places left out, the database did not answer', error)

  return [...pages, ...(data ?? []).map(d => ({
    url: `${BASE_URL}/destinations/${d.slug}`,
    ...(d.updated_at && { lastModified: new Date(d.updated_at) }),
  }))]
}
