import type { Metadata } from 'next'
import StoryPage from '@/components/site/StoryPage'
import { FOOD } from '@/content/stories'

export const metadata: Metadata = {
  title: `${FOOD.title.en} | ${FOOD.title.th}`,
  description: `${FOOD.title.en}. ${FOOD.title.th} · ${FOOD.title.lo}`,
  alternates: { canonical: 'https://alancoffeetravel.com/food' },
  openGraph: {
    type: 'website',
    siteName: 'Alan Coffee & Travel',
    title: `${FOOD.title.en} | ${FOOD.title.th}`,
    description: FOOD.intro.en,
    url: 'https://alancoffeetravel.com/food',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel, Attapeu, Laos' }],
  },
  robots: { index: false }, // until the owner has read the text; then also the menu and the sitemap
}

export default function FoodPage() {
  return <StoryPage story={FOOD} />
}
