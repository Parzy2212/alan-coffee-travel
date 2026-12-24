import type { Metadata } from 'next'
import AboutClient from './AboutClient'

export const metadata: Metadata = {
  title: 'About — ກ່ຽວກັບເຮົາ | ท่องเที่ยวลาว',
  description:
    'Attapeu, southern Laos: places to visit and how to reach Alan Coffee & Travel. The café and tours are not open yet. ອັດຕະປື ລາວ | อัตตะปือ ลาว',
  keywords: [
    'about Alan Coffee Travel', 'Attapeu guesthouse',
    'ກ່ຽວກັບ Alan Coffee', 'ອັດຕະປື', 'อัตตะปือ', 'ท่องเที่ยวลาว', 'ທ່ອງທ່ຽວລາວ',
  ],
  alternates: {
    canonical: 'https://alancoffeetravel.com/about',
  },
  openGraph: {
    type: 'website',
    siteName: 'Alan Coffee & Travel',
    title: 'About Alan Coffee & Travel — Attapeu, Laos',
    description:
      'Attapeu, southern Laos: places to visit. The café and tours are not open yet. ອັດຕະປື ລາວ | อัตตะปือ',
    url: 'https://alancoffeetravel.com/about',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel — Attapeu, Laos' }],
  },
}

export default function AboutPage() {
  return <AboutClient />
}
