import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import StoryPage from '@/components/site/StoryPage'
import { HISTORY } from '@/content/stories'

export const metadata: Metadata = {
  title: `${HISTORY.title.en} | ${HISTORY.title.th}`,
  description: `${HISTORY.title.en}. ${HISTORY.title.th} · ${HISTORY.title.lo}`,
  alternates: { canonical: 'https://alancoffeetravel.com/history' },
  robots: { index: false }, // until the owner has read the text; then also the menu and the sitemap
}

export default function HistoryPage() {
  if (!HISTORY.sections.length) notFound()
  return <StoryPage story={HISTORY} />
}
