import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import StoryPage from '@/components/site/StoryPage'
import { FOOD } from '@/content/stories'

export const metadata: Metadata = {
  title: `${FOOD.title.en} | ${FOOD.title.th}`,
  description: `${FOOD.title.en}. ${FOOD.title.th} · ${FOOD.title.lo}`,
  alternates: { canonical: 'https://alancoffeetravel.com/food' },
  robots: { index: false }, // until the owner has read the text; then also the menu and the sitemap
}

export default function FoodPage() {
  if (!FOOD.sections.length) notFound()
  return <StoryPage story={FOOD} />
}
