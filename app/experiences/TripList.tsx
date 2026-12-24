import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { placeRegion } from '@/lib/place-text'
import s from '../destinations/places.module.css'
import g from '../guides/guides.module.css'

export type TripCard = {
  id: string
  slug: string | null
  title_en: string | null
  title_lo: string | null
  cover_image_url: string | null
  region: string | null
  duration_hours: number | null
  duration_days: number | null
}
export const TRIP_CARD_COLUMNS = 'id, slug, title_en, title_lo, cover_image_url, region, duration_hours, duration_days'

export const tripTitle = (t: Pick<TripCard, 'title_en' | 'title_lo'>, lang: Lang): string => (lang === 'lo' && t.title_lo) || t.title_en || t.title_lo || ''

export const tripFacts = (t: Pick<TripCard, 'region' | 'duration_hours' | 'duration_days'>, lang: Lang): string =>
  [
    placeRegion(t, lang),
    t.duration_days ? tr('exp_days', lang).replace('{n}', String(t.duration_days)) : t.duration_hours ? tr('exp_hours', lang).replace('{n}', String(t.duration_hours)) : null,
  ].filter(Boolean).join(' · ')

export default function TripList({ trips, lang }: { trips: TripCard[]; lang: Lang }) {
  return (
    <ul className={`${s.list} ${g.trips}`}>
      {trips.map(t => {
        const href = `/experiences/${t.slug ?? t.id}`
        return (
          <li key={t.id}>
            {t.cover_image_url && <a href={href} tabIndex={-1} aria-hidden><img className={s.photo} src={t.cover_image_url} alt="" loading="lazy" /></a>}
            <h3><a href={href}>{tripTitle(t, lang)}</a></h3>
            <p className={s.sec}>{tripFacts(t, lang)}</p>
          </li>
        )
      })}
    </ul>
  )
}
