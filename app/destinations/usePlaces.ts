import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { PlaceText } from '@/lib/place-text'
import { PLACE_GUIDES } from '@/content/place-guides'

export type Place = PlaceText & {
  id: string
  excerpt_lo: string | null
  featured: boolean | null
  district: string | null
  image_urls: string[] | null
  transport_price: string | null
  location_lat: number | null
  location_lng: number | null
}

const nearestFirst = (a: Place, b: Place) =>
  Number(b.featured ?? false) - Number(a.featured ?? false) || (PLACE_GUIDES[a.slug]?.km ?? 1e6) - (PLACE_GUIDES[b.slug]?.km ?? 1e6)

// places: null while loading
export function usePlaces() {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('destinations').select('*').eq('status', 'active')
    if (error) {
      console.error('usePlaces: failed to load destinations', error)
      setFailed(true)
    } else setPlaces((data as Place[]).sort(nearestFirst))
  }, [])
  useEffect(() => { void load() }, [load])
  return { places, failed, load }
}
