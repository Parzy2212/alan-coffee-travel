import { supabase } from '@/lib/supabase'
import { GUIDE_COLUMNS } from '@/lib/guide-columns'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { TRIP_CARD_COLUMNS } from '../../experiences/TripList'
import GuideProfileClient from './GuideProfileClient'

export const runtime = 'edge'

const BASE_URL = 'https://alancoffeetravel.com'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { data } = await supabase
    .from('guides')
    .select('name, bio, bio_en, province, profile_photo_url, photo_url, specialties, languages, languages_spoken')
    .eq('slug', slug)
    .single()

  if (!data) return { title: 'Guide' }

  const name = data.name
  const province = data.province || 'Laos'
  const bio = data.bio_en ?? data.bio
  const photo = data.profile_photo_url ?? data.photo_url
  const description = bio
    ? `${bio.slice(0, 150)}${bio.length > 150 ? '…' : ''} — ${province}, Laos`
    : `${name}, guide in ${province}, Laos. Tours are not open yet.`

  return {
    title: `${name} — Guide, ${province}`,
    description,
    keywords: [
      name, province, 'Laos guide', 'local guide Laos',
      'ທ່ອງທ່ຽວລາວ', 'ท่องเที่ยวลาว',
      ...(data.specialties ?? []),
      ...(data.languages_spoken ?? data.languages ?? []),
    ],
    alternates: { canonical: `${BASE_URL}/guides/${slug}` },
    openGraph: {
      title: `${name} — Guide, ${province}`,
      description,
      url: `${BASE_URL}/guides/${slug}`,
      images: photo
        ? [{ url: photo, width: 800, height: 800, alt: name }]
        : [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel' }],
    },
  }
}

export default async function GuideProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const { data: guide } = await supabase
    .from('guides')
    .select(GUIDE_COLUMNS)
    .eq('slug', slug)
    .single()

  if (!guide) notFound()

  const { data: trips } = await supabase.from('experiences').select(TRIP_CARD_COLUMNS).eq('guide_id', guide.id).eq('status', 'active').order('featured', { ascending: false })

  const guideJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: guide.name,
    description: guide.bio_en ?? guide.bio ?? '',
    url: `${BASE_URL}/guides/${slug}`,
    ...(guide.profile_photo_url ?? guide.photo_url
      ? { image: guide.profile_photo_url ?? guide.photo_url }
      : {}),
    jobTitle: 'Guide',
    ...(guide.province ? { address: { '@type': 'PostalAddress', addressRegion: guide.province, addressCountry: 'LA' } } : {}),
  }

  return (
    <GuideProfileClient
      guide={guide}
      trips={trips ?? []}
      guideJsonLd={guideJsonLd}
    />
  )
}
