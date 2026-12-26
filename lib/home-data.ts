import { getSupabase } from '@/lib/supabase'
import { airbnbUrl } from '@/lib/airbnb'
import { ROOMS_OPEN } from '@/lib/open-parts'

export const PLACE_SLUG = 'sae-pong-lai-waterfall'

export type HomeData = {
  placeOnline: boolean // the waterfall page is published, so the homepage may link to it
  heroImageUrl: string | null
  airbnbUrl: string | null
}

// Never throws. The page can stand without any of this: no picture chosen = the built-in one, no Airbnb link = no room part,
// and when the check itself fails the waterfall stays, because its page is published in normal times.
export async function fetchHomeData(signal: AbortSignal): Promise<{ data: HomeData; complete: boolean }> {
  const supabase = getSupabase()
  const [place, settings] = await Promise.all([
    supabase.from('destinations').select('id').eq('slug', PLACE_SLUG).eq('status', 'active').abortSignal(signal).maybeSingle(),
    supabase.from('site_settings').select('key,value').in('key', ['hero_image_url', 'airbnb_url']).abortSignal(signal),
  ])
  if (place.error) console.error('fetchHomeData: waterfall page', place.error)
  if (settings.error) console.error('fetchHomeData: settings', settings.error)
  const setting = (key: string): string | null => settings.data?.find(r => r.key === key)?.value || null
  return {
    data: {
      placeOnline: place.error ? true : place.data !== null,
      heroImageUrl: setting('hero_image_url'),
      airbnbUrl: ROOMS_OPEN ? airbnbUrl(setting('airbnb_url') ?? '') : null,
    },
    complete: !place.error && !settings.error,
  }
}
