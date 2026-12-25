import { cache } from 'react'
import { supabase } from '@/lib/supabase'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { TRIP_CARD_COLUMNS } from '../TripList'
import type { Guide } from '@/lib/guide-text'
import { GUIDES_OPEN } from '@/lib/guides-open'
import ExperienceDetailClient, { type Trip } from './ExperienceDetailClient'

export const runtime = 'edge'

const BASE_URL = 'https://alancoffeetravel.com'

// trips without a slug are linked by id; asking the id column for a word is an error, not "no rows"
const keyOf = (slug: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(slug) ? 'id' : 'slug'

// Named one by one: a price or rating in a row would otherwise travel to the visitor's browser.
const TRIP_COLUMNS = `${TRIP_CARD_COLUMNS}, category, summary_en, description_en, image_urls, difficulty, min_group, max_group, languages, highlights, includes, excludes, what_to_bring, meeting_point` as const

const loadTrip = cache(async (slug: string) => {
  const { data, error } = await supabase.from('experiences').select(`${TRIP_COLUMNS}, guides(id, name, slug)`).eq(keyOf(slug), slug).maybeSingle<Trip & { category: string | null; guides: Pick<Guide, 'id' | 'name' | 'slug'> | null }>()
  if (error) throw error
  return data
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const data = await loadTrip(slug)

  if (!data) return { title: 'Trip' }

  const title = data.title_en ?? 'Trip in Laos'
  const description = data.summary_en ?? `${title}, ${data.region ?? 'Laos'}. Tours are not open yet.`

  return {
    title: `${title} — ${data.region ?? 'Laos'}`,
    description,
    keywords: [title, data.region ?? 'Laos', data.category ?? '', 'ທ່ອງທ່ຽວລາວ', 'ท่องเที่ยวลาว'],
    alternates: { canonical: `${BASE_URL}/experiences/${slug}` },
    openGraph: {
      title: title,
      description,
      url: `${BASE_URL}/experiences/${slug}`,
      images: data.cover_image_url
        ? [{ url: data.cover_image_url, width: 1200, height: 630, alt: title }]
        : [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel' }],
    },
  }
}

export default async function ExperienceDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const found = await loadTrip(slug)
  if (!found) notFound()
  const { guides: guide, ...trip } = found

  const { data: similar, error } = await supabase.from('experiences').select(TRIP_CARD_COLUMNS)
    .eq('status', 'active').neq('id', trip.id).eq('category', trip.category ?? '').limit(3)
  if (error) console.error('ExperienceDetailPage: failed to load similar trips', error)

  const tripJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'TouristTrip',
    name: trip.title_en,
    description: trip.summary_en ?? '',
    url: `${BASE_URL}/experiences/${slug}`,
    ...(trip.cover_image_url ? { image: trip.cover_image_url } : {}),
    provider: {
      '@type': 'LocalBusiness',
      name: 'Alan Coffee & Travel',
      url: BASE_URL,
    },
  }

  return (
    <ExperienceDetailClient trip={trip} guide={GUIDES_OPEN ? guide : null} guideId={guide?.id} similar={similar ?? []} tripJsonLd={tripJsonLd} />
  )
}
