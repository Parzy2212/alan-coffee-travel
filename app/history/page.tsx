import type { Metadata } from 'next'
import StoryPage from '@/components/site/StoryPage'
import { HISTORY } from '@/content/stories'

export const metadata: Metadata = {
  title: `${HISTORY.title.en} | ${HISTORY.title.th}`,
  description: `${HISTORY.title.en}. ${HISTORY.title.th} · ${HISTORY.title.lo}`,
  alternates: { canonical: 'https://alancoffeetravel.com/history' },
  openGraph: {
    type: 'website',
    siteName: 'Alan Coffee & Travel',
    title: `${HISTORY.title.en} | ${HISTORY.title.th}`,
    description: HISTORY.intro.en,
    url: 'https://alancoffeetravel.com/history',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel, Attapeu, Laos' }],
  },
  robots: { index: false }, // until the owner has read the text; then also the menu and the sitemap
}

export default function HistoryPage() {
  return <StoryPage story={HISTORY} />
}
