import { cache } from 'react'
import { supabase } from '@/lib/supabase'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import DestinationDetailClient from './DestinationDetailClient'
import { PROVINCE_DISTRICTS } from '@/lib/lao-districts'

export const runtime = 'edge'

const BASE_URL = 'https://alancoffeetravel.com'

// An outage must not tell Google and visitors that the place does not exist: only "no such row" is a 404.
const loadPlace = cache(async (slug: string) => {
  const { data, error } = await supabase.from('destinations').select('*').eq('slug', slug).maybeSingle()
  if (error) throw error
  return data
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const data = await loadPlace(slug)

  if (!data) return { title: 'Destination' }

  const heroImage = data.image_urls?.[0]
  const region = data.region || 'Laos'
  const title = data.title_en
  const description =
    data.excerpt_en
      ? `${data.excerpt_en} — ${region}, Laos. ທ່ອງທ່ຽວລາວ | ท่องเที่ยวลาว`
      : `${title} — ${region}, Laos. ທ່ອງທ່ຽວລາວ | ท่องเที่ยวลาว`

  return {
    title: `${title} — ${region}`,
    description,
    keywords: [
      title, region, 'Laos travel', 'ທ່ອງທ່ຽວລາວ', 'ท่องเที่ยวลาว',
      `${region} tourism`, `${region} Laos`, 'Laos destinations',
      `สถานที่ท่องเที่ยว${region}`, `ທ່ຽວ${region}`,
      ...(data.title_lo ? [data.title_lo] : []),
    ],
    alternates: {
      canonical: `${BASE_URL}/destinations/${slug}`,
    },
    openGraph: {
      type: 'website',
      siteName: 'Alan Coffee & Travel',
      title: `${title} — ${region}, Laos | Alan Coffee & Travel`,
      description: data.excerpt_en || `${title} — ${region}, Laos`,
      url: `${BASE_URL}/destinations/${slug}`,
      images: heroImage
        ? [{ url: heroImage, alt: `${title} — ${region}, Laos` }]
        : [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Alan Coffee & Travel — Laos' }],
    },
  }
}

export default async function DestinationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const destination = await loadPlace(slug)
  if (!destination) notFound()

  // the row holds the district's slug
  const district = PROVINCE_DISTRICTS[destination.region]?.find(d => d.slug === destination.district) ?? null

  const attractionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'TouristAttraction',
    name: destination.title_en,
    ...(destination.title_lo && { alternateName: destination.title_lo }),
    description: destination.excerpt_en || destination.description_en || `${destination.title_en} — ${destination.region}, Laos`,
    url: `${BASE_URL}/destinations/${slug}`,
    ...(destination.image_urls?.[0] && { image: destination.image_urls[0] }),
    address: {
      '@type': 'PostalAddress',
      addressLocality: district?.name ?? destination.region,
      addressRegion: destination.region,
      addressCountry: 'LA',
    },
    ...(destination.location_lat && destination.location_lng && {
      geo: {
        '@type': 'GeoCoordinates',
        latitude: destination.location_lat,
        longitude: destination.location_lng,
      },
    }),
  }

  return (
    <DestinationDetailClient
      destination={destination}
      district={district}
      attractionJsonLd={attractionJsonLd}
    />
  )
}
