import type { Metadata } from 'next'
import MapClient from './MapClient'

export const metadata: Metadata = {
  title: 'Map of Attapeu — ແຜນທີ່ອັດຕະປື | แผนที่อัตตะปือ',
  description: 'A map of places to visit around Attapeu, southern Laos.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/map',
  },
}

export default function MapPage() {
  return <MapClient />
}
