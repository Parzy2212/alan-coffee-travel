import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { displayGuideName } from '@/lib/guideNameOverrides'
import { LANGUAGES, wordIn } from '@/lib/guide-words'
import { placeRegion } from '@/lib/place-text'

export type Guide = {
  id: string
  name: string
  slug: string | null
  photo_url: string | null
  profile_photo_url: string | null
  cover_photo_url: string | null
  gallery_photos: string[] | null
  province: string | null
  languages: string[] | null
  languages_spoken: string[] | null
  specialties: string[] | null
  bio: string | null
  bio_en: string | null
  bio_th: string | null
  bio_lo: string | null
  experience_years: number | null
  years_experience: number | null
}

export const guideName = (g: Pick<Guide, 'id' | 'name'>, lang: Lang): string => (lang === 'th' ? g.name : displayGuideName(g))
export const guidePhoto = (g: Pick<Guide, 'photo_url' | 'profile_photo_url'>): string | null => g.profile_photo_url || g.photo_url
export const guideLanguages = (g: Pick<Guide, 'languages' | 'languages_spoken'>): string[] => g.languages_spoken ?? g.languages ?? []

export function guideBio(g: Guide, lang: Lang): { text: string; lang: Lang } | null {
  for (const l of [lang, 'en', 'th', 'lo'] as const) {
    const text = g[`bio_${l}`] || (l === 'en' && g.bio)
    if (text) return { text, lang: l }
  }
  return null
}

export function guideFacts(g: Guide, lang: Lang): string[] {
  const years = g.years_experience ?? g.experience_years, languages = guideLanguages(g)
  return [
    placeRegion({ region: g.province }, lang),
    languages.length ? `${tr('guides_speaks', lang)} ${languages.map(l => wordIn(LANGUAGES, l, lang)).join(', ')}` : null,
    years ? tr('guides_years', lang).replace('{n}', String(years)) : null,
  ].filter((x): x is string => !!x)
}
