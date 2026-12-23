import type { Metadata } from 'next'
import DestinationsClient from './DestinationsClient'

export const metadata: Metadata = {
  title: 'Places to visit in Attapeu — ທ່ຽວອັດຕະປື | ที่เที่ยวอัตตะปือ',
  description: 'Places to visit around Attapeu, southern Laos, with a map.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/destinations',
  },
}

export default function DestinationsPage() {
  return <DestinationsClient />
}
