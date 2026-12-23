import { getSupabase } from '@/lib/supabase'

export const PLACE_SLUG = 'sae-pong-lai-waterfall'

export type HomeData = {
  placeOnline: boolean // the waterfall page is published, so the homepage may link to it
  heroImageUrl: string | null
  roomImageUrl: string | null
}

// Never throws. The page can stand without any of this: no picture chosen = the built-in one (or none for the room),
// and when the check itself fails the waterfall stays, because its page is published in normal times.
export async function fetchHomeData(signal: AbortSignal): Promise<HomeData> {
  const supabase = getSupabase()
  const [place, pictures] = await Promise.all([
    supabase.from('destinations').select('id').eq('slug', PLACE_SLUG).eq('status', 'active').abortSignal(signal).maybeSingle(),
    supabase.from('site_settings').select('key,value').in('key', ['hero_image_url', 'room_image_url']).abortSignal(signal),
  ])
  if (place.error) console.error('fetchHomeData: waterfall page', place.error)
  if (pictures.error) console.error('fetchHomeData: pictures', pictures.error)
  const picture = (key: string): string | null => pictures.data?.find(r => r.key === key)?.value || null
  return {
    placeOnline: place.error ? true : place.data !== null,
    heroImageUrl: picture('hero_image_url'),
    roomImageUrl: picture('room_image_url'),
  }
}
