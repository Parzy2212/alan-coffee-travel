import type { Metadata } from 'next'
import HomeClient from '@/components/HomeClient'
import { fetchHomeData } from '@/lib/home-data'

export const runtime = 'edge'

const title = 'Attapeu, Laos: places to visit and history | ที่เที่ยวอัตตะปือ | ທ່ຽວອັດຕະປື — Alan Coffee & Travel'
const description = 'Attapeu, southern Laos: waterfalls, the old stupa, rivers and a map. ที่เที่ยวและประวัติศาสตร์อัตตะปือ ลาวใต้ · ບ່ອນທ່ຽວ ແລະ ປະຫວັດສາດອັດຕະປື'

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
