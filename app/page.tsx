import type { Metadata } from 'next'
import HomeClient from '@/components/HomeClient'
import { fetchHomeData } from '@/lib/home-data'

export const runtime = 'edge'

const title = 'Alan Coffee & Travel — Rooms in Attapeu, Laos | ห้องพักอัตตะปือ | ຫ້ອງພັກອັດຕະປື'
const description = 'Rooms in Attapeu, southern Laos, with a waterfall in the same province. Ask on WhatsApp in Thai, Lao or English. ห้องพักในอัตตะปือ · ຫ້ອງພັກໃນອັດຕະປື'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: 'https://alancoffeetravel.com' },
  openGraph: {
    title,
    description,
    url: 'https://alancoffeetravel.com',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Sae Pong Lai Waterfall, Attapeu' }],
  },
}

// Fetched per request so a picture changed in /admin shows without a redeploy.
export default async function Home() {
  return <HomeClient data={await fetchHomeData(AbortSignal.timeout(2500))} />
}
