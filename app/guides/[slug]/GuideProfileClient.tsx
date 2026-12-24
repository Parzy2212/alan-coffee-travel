'use client'
import { useState } from 'react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import JsonLd from '@/components/JsonLd'
import InquiryModal from '@/components/InquiryModal'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { guideBio, guideFacts, guideName, guidePhoto, type Guide } from '@/lib/guide-text'
import { SPECIALTIES, wordIn } from '@/lib/guide-words'
import TripList, { type TripCard } from '../../experiences/TripList'
import site from '@/components/site/site.module.css'
import s from '../../destinations/places.module.css'
import g from '../guides.module.css'

export default function GuideProfileClient({ guide, trips, guideJsonLd }: { guide: Guide; trips: TripCard[]; guideJsonLd: object }) {
  const { lang } = useLang()
  const [asking, setAsking] = useState(false)
  const name = guideName(guide, lang), photo = guidePhoto(guide), bio = guideBio(guide, lang)
  const pictures = [...new Set([guide.cover_photo_url, ...(guide.gallery_photos ?? [])])].filter((x): x is string => !!x)

  return (
    <div className={`site ${s.page}`}>
      <JsonLd data={guideJsonLd} />
      <InquiryModal open={asking} title={`${tr('gp_contact', lang)}: ${name}`} guideId={guide.id} onClose={() => setAsking(false)} lang={lang} />
      <Navbar />
      <main className={`${site.wrap} ${s.detail} ${g.words}`}>
        <p className={s.back}><a className={s.link} href="/guides">{tr('guides_all', lang)}</a></p>
        <div className={photo ? g.person : undefined}>
          {photo && <img className={g.face} src={photo} alt={name} />}
          <div>
            <h1>{name}</h1>
            <p className={s.sec}>{guideFacts(guide, lang).join(' · ')}</p>
            {bio && <p className={`${g.text} ${g.closed}`} lang={bio.lang}>{bio.text}</p>}
            {!!guide.specialties?.length && <div className={g.skills}><h2>{tr('gp_specialties', lang)}</h2><ul className={g.points}>{guide.specialties.map(x => <li key={x}>{wordIn(SPECIALTIES, x, lang)}</li>)}</ul></div>}
            <div className={s.acts}><button type="button" className={`${site.btn} ${g.ask}`} onClick={() => setAsking(true)}>{tr('gp_contact', lang)}</button></div>
            <p className={g.closed}>{tr('exp_h1', lang)}</p>
          </div>
        </div>

        {trips.length > 0 && <section className={g.block}><h2>{tr('exp_eyebrow', lang)}</h2><TripList trips={trips} lang={lang} /></section>}
        {pictures.length > 0 && (
          <section className={g.block}>
            <h2>{tr('gp_photos', lang)}</h2>
            <div className={s.more}>{pictures.map((url, i) => <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={`${name} ${i + 1}`} loading="lazy" /></a>)}</div>
          </section>
        )}
      </main>
      <Footer lang={lang} />
    </div>
  )
}
