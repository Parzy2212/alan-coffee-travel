import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { displayGuideName } from '@/lib/guideNameOverrides'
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

const LANGUAGE_KEYS: Record<string, Parameters<typeof tr>[0]> = { Lao: 'lang_lao', Thai: 'lang_thai', English: 'lang_english' }

export const guideName = (g: Pick<Guide, 'id' | 'name'>, lang: Lang): string => (lang === 'th' ? g.name : displayGuideName(g))
export const guidePhoto = (g: Pick<Guide, 'photo_url' | 'profile_photo_url'>): string | null => g.profile_photo_url || g.photo_url
export const guideLanguages = (g: Pick<Guide, 'languages' | 'languages_spoken'>): string[] => g.languages_spoken ?? g.languages ?? []
export const languageName = (name: string, lang: Lang): string => (LANGUAGE_KEYS[name] ? tr(LANGUAGE_KEYS[name], lang) : name)

export function guideBio(g: Guide, lang: Lang): { text: string; lang: Lang } | null {
  const own = g[`bio_${lang}`]
  if (own) return { text: own, lang }
  const text = g.bio_en || g.bio
  return text ? { text, lang: 'en' } : null
}

export function guideFacts(g: Guide, lang: Lang): string[] {
  const years = g.years_experience ?? g.experience_years, languages = guideLanguages(g)
  return [
    placeRegion({ region: g.province }, lang),
    languages.length ? `${tr('guides_speaks', lang)} ${languages.map(l => languageName(l, lang)).join(', ')}` : null,
    years ? tr('guides_years', lang).replace('{n}', String(years)) : null,
  ].filter((x): x is string => !!x)
}
