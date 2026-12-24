import type { Metadata } from 'next'
import ExperiencesClient from './ExperiencesClient'

export const metadata: Metadata = {
  title: 'Trips in Attapeu',
  description: 'Tours in Attapeu, southern Laos are not open yet. We will announce it here when they open.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/experiences',
  },
}

export default function ExperiencesPage() {
  return <ExperiencesClient />
}
