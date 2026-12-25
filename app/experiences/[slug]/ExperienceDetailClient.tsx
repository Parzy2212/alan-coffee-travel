'use client'
import { useState } from 'react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import JsonLd from '@/components/JsonLd'
import InquiryModal from '@/components/InquiryModal'
import { useLang } from '@/contexts/LanguageContext'
import { GUIDES_OPEN } from '@/lib/guides-open'
import { tr } from '@/lib/translations'
import { guideName, type Guide } from '@/lib/guide-text'
import { LANGUAGES, wordIn } from '@/lib/guide-words'
import TripList, { tripFacts, tripTitle, type TripCard } from '../TripList'
import site from '@/components/site/site.module.css'
import s from '../../destinations/places.module.css'
import g from '../../guides/guides.module.css'

export type Trip = TripCard & {
  summary_en: string | null
  description_en: string | null
  image_urls: string[] | null
  difficulty: string | null
  min_group: number | null
  max_group: number | null
  languages: string[] | null
  highlights: string[] | null
  includes: string[] | null
  excludes: string[] | null
  what_to_bring: string[] | null
  meeting_point: string | null
}

function Points({ title, items }: { title: string; items: string[] | null }) {
  if (!items?.length) return null
  return <section className={g.block}><h2>{title}</h2><ul className={g.points} lang="en">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></section>
}

export default function ExperienceDetailClient({ trip, guide, similar, tripJsonLd }: { trip: Trip; guide: Pick<Guide, 'id' | 'name' | 'slug'> | null; similar: TripCard[]; tripJsonLd: object }) {
  const { lang } = useLang()
  const [asking, setAsking] = useState(false)
  const title = tripTitle(trip, lang)
  const [first, ...more] = [...new Set(trip.image_urls?.length ? trip.image_urls : [trip.cover_image_url])].filter((x): x is string => !!x)
  const { min_group: min, max_group: max } = trip
  const people = max ? (min && min < max ? `${min}–${max}` : `${max}`) : min && min > 1 ? `${min}+` : null // the database puts 1 in min when nobody filled it in

  return (
    <div className={`site ${s.page}`}>
      <JsonLd data={tripJsonLd} />
      <InquiryModal open={asking} title={`${tr('exp_book', lang)}: ${title}`} experienceId={trip.id} guideId={guide?.id} onClose={() => setAsking(false)} lang={lang} />
      <Navbar />
      <main className={`${site.wrap} ${s.detail} ${g.words}`}>
        <p className={s.back}><a className={s.link} href="/experiences">{tr('exp_all', lang)}</a></p>
        <h1>{title}</h1>
        <p className={s.sec}>{tripFacts(trip, lang)}</p>

        {first && <img className={s.photo} src={first} alt={title} fetchPriority="high" />}
        {more.length > 0 && <div className={s.more}>{more.map((url, i) => <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={`${title} ${i + 2}`} loading="lazy" /></a>)}</div>}

        <div className={s.body}>
          <div>
            {trip.summary_en && <p className={g.text} lang="en">{trip.summary_en}</p>}
            {trip.description_en && <p className={g.text} lang="en">{trip.description_en}</p>}
            <Points title={tr('exp_highlights', lang)} items={trip.highlights} />
            <div className={g.pair}>
              <Points title={tr('exp_includes', lang)} items={trip.includes} />
              <Points title={tr('exp_excludes', lang)} items={trip.excludes} />
            </div>
            <Points title={tr('exp_bring', lang)} items={trip.what_to_bring} />
          </div>
          <div>
            <ul className={s.facts}>
              <li>{tr('exp_h1', lang)}</li>
              {people && <li>{tr('exp_group', lang)}: {people} {tr('exp_min_max', lang)}</li>}
              {trip.difficulty && <li>{tr('exp_difficulty', lang)}: {trip.difficulty}</li>}
              {!!trip.languages?.length && <li>{tr('exp_lang', lang)}: {trip.languages.map(l => wordIn(LANGUAGES, l, lang)).join(', ')}</li>}
              {trip.meeting_point && <li>{tr('exp_meeting', lang)}: {trip.meeting_point}</li>}
              {GUIDES_OPEN && guide && <li>{tr('about_guide', lang)}: {guide.slug ? <a className={s.link} href={`/guides/${guide.slug}`}>{guideName(guide, lang)}</a> : guideName(guide, lang)}</li>}
            </ul>
            <div className={s.buttons}><button type="button" className={`${site.btn} ${g.ask}`} onClick={() => setAsking(true)}>{tr('exp_book', lang)}</button></div>
          </div>
        </div>
        {similar.length > 0 && <section className={g.block}><h2>{tr('exp_similar', lang)}</h2><TripList trips={similar} lang={lang} /></section>}
      </main>
      <Footer lang={lang} />
    </div>
  )
}
