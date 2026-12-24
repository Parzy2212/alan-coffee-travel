import type { Metadata } from 'next'
import GuidesClient from './GuidesClient'

export const metadata: Metadata = {
  title: 'Guides in Attapeu',
  description: 'Guides in Attapeu, southern Laos. Tours are not open yet.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/guides',
  },
}

export default function GuidesPage() {
  return <GuidesClient />
}
