import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { PLACE_SLUG } from '@/lib/home-data'
import { PLACE_GUIDES, tripLine } from '@/content/place-guides'

export type PlaceText = {
  slug: string
  title_en: string
  title_th: string | null
  title_lo: string | null
  description_en: string | null
  description_th: string | null
  description_lo: string | null
  excerpt_en: string | null
  region: string | null
}

// Places are written in English first. Without a Thai or Lao text the English one is shown, except for
// Sae Pong Lai, whose translations are already on the homepage.
export const placeTitle = (p: PlaceText, lang: Lang): string =>
  p[`title_${lang}`] || (p.slug === PLACE_SLUG ? tr('home_place_title', lang) : p.title_en)

export function placeText(p: PlaceText, lang: Lang, short: boolean): { text: string; lang: Lang } | null {
  const own = p[`description_${lang}`]
  if (lang !== 'en' && own) return { text: own, lang }
  if (lang !== 'en' && p.slug === PLACE_SLUG) return { text: tr('home_place_text', lang), lang }
  const text = short ? p.excerpt_en || p.description_en : p.description_en || p.excerpt_en
  return text ? { text, lang: 'en' } : null
}

export const placeRegion = (p: Pick<PlaceText, 'region'>, lang: Lang): string | null =>
  p.region === 'Attapeu' ? tr('home_place_where', lang) : p.region

// The map's pop-up shows title_en and excerpt_en: hand it the texts of the chosen language there.
export const forMap = <P extends PlaceText>(places: P[], lang: Lang) =>
  places.map(p => ({ ...p, title_en: placeTitle(p, lang), excerpt_en: placeText(p, lang, true)?.text ?? null, trip: [tripLine(p.slug, lang), PLACE_GUIDES[p.slug]?.unsure?.[lang]].filter(Boolean).join(' · ') || null }))
