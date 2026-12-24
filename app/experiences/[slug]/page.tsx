import { supabase } from '@/lib/supabase'
import { GUIDE_COLUMNS } from '@/lib/guide-columns'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { TRIP_CARD_COLUMNS } from '../TripList'
import ExperienceDetailClient from './ExperienceDetailClient'

export const runtime = 'edge'

const BASE_URL = 'https://alancoffeetravel.com'

// trips without a slug are linked by id; asking the id column for a word is an error, not "no rows"
const keyOf = (slug: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(slug) ? 'id' : 'slug'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { data } = await supabase
    .from('experiences')
    .select('title_en, summary_en, cover_image_url, region, category')
    .eq(keyOf(slug), slug)
    .single()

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

  const { data: experience } = await supabase
    .from('experiences')
    .select(`*, guides(${GUIDE_COLUMNS})`)
    .eq(keyOf(slug), slug)
    .single()

  if (!experience) notFound()

  const { data: similar } = await supabase.from('experiences').select(TRIP_CARD_COLUMNS)
    .eq('status', 'active').neq('id', experience.id).eq('category', experience.category ?? '').limit(3)

  const tripJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'TouristTrip',
    name: experience.title_en,
    description: experience.summary_en ?? '',
    url: `${BASE_URL}/experiences/${slug}`,
    ...(experience.cover_image_url ? { image: experience.cover_image_url } : {}),
    provider: {
      '@type': 'LocalBusiness',
      name: 'Alan Coffee & Travel',
      url: BASE_URL,
    },
  }

  return (
    <ExperienceDetailClient trip={experience} guide={experience.guides ?? null} similar={similar ?? []} tripJsonLd={tripJsonLd} />
  )
}
