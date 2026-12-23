import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { PlaceText } from '@/lib/place-text'

export type Place = PlaceText & {
  id: string
  excerpt_lo: string | null
  district: string | null
  image_urls: string[] | null
  transport_price: string | null
  location_lat: number | null
  location_lng: number | null
}

// places: null while loading
export function usePlaces() {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('destinations').select('*').eq('status', 'active').order('featured', { ascending: false })
    if (error) {
      console.error('usePlaces: failed to load destinations', error)
      setFailed(true)
    } else setPlaces(data as Place[])
  }, [])
  useEffect(() => { void load() }, [load])
  return { places, failed, load }
}
