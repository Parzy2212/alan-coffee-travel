import type { Metadata } from 'next'
import HomeClient from '@/components/HomeClient'
import { homeData } from '@/lib/home-cache'

export const runtime = 'edge'

const title = 'Attapeu, Laos: places to visit and history | ที่เที่ยวอัตตะปือ | ທ່ຽວອັດຕະປື — Alan Coffee & Travel'
const description = 'Attapeu, southern Laos: waterfalls, the old stupa, rivers and a map. ที่เที่ยวและประวัติศาสตร์อัตตะปือ ลาวใต้ · ບ່ອນທ່ຽວ ແລະ ປະຫວັດສາດອັດຕະປື'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: 'https://alancoffeetravel.com' },
}

// Read per request, not at build time, so a picture changed in /admin shows without a redeploy.
export default async function Home() {
  return <HomeClient data={await homeData()} />
}
