'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import JsonLd from '@/components/JsonLd'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { whatsappUrl } from '@/lib/contact'
import { PLACE_SLUG } from '@/lib/home-data'
import { placeRegion, placeText, placeTitle, type PlaceText } from '@/lib/place-text'
import type { District } from '@/lib/lao-districts'
import { smallPhoto } from '@/lib/small-photo'
import site from '@/components/site/site.module.css'
import s from '../places.module.css'

type Destination = PlaceText & {
  image_urls: string[] | null
  transport_price: string | null
  location_lat: number | null
  location_lng: number | null
}

export default function DestinationDetailClient({ destination, district, attractionJsonLd }: { destination: Destination; district: District | null; attractionJsonLd: object }) {
  const { lang } = useLang()
  const title = placeTitle(destination, lang)
  const text = placeText(destination, lang, false)
  const [first, ...more] = destination.image_urls ?? []

  return (
    <div className={`site ${s.page}`}>
      <JsonLd data={attractionJsonLd} />
      <Navbar />
      <main className={`${site.wrap} ${s.detail}`}>
        <p className={s.back}><a className={s.link} href="/destinations">{tr('place_all', lang)}</a></p>
        <h1>{title}</h1>
        {destination.region && <p className={s.sec}>{[lang === 'th' ? district?.th : district?.name, placeRegion(destination, lang)].filter(Boolean).join(', ')}</p>}

        {first && <img className={s.photo} src={smallPhoto(first)} alt={title} fetchPriority="high" />}
        {more.length > 0 && <div className={s.more}>{more.map((url, i) => <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={smallPhoto(url)} alt={`${title} ${i + 2}`} loading="lazy" /></a>)}</div>}

        <div className={s.body}>
          {text ? <p lang={text.lang}>{text.text}</p> : <p className={s.sec}>{tr('place_ask_more', lang)}</p>}
          <div>
            {(destination.slug === PLACE_SLUG || destination.transport_price) && (
              <ul className={s.facts}>
                {destination.slug === PLACE_SLUG && <><li>{tr('home_place_walk', lang)}</li><li>{tr('home_place_signal', lang)}</li></>}
                {destination.transport_price && <li>{tr('detail_label_transport', lang)}: {destination.transport_price}</li>}
              </ul>
            )}
            <div className={s.buttons}>
              {destination.location_lat && destination.location_lng && (
                <a className={site.btn} href={`https://www.google.com/maps?q=${destination.location_lat},${destination.location_lng}`} target="_blank" rel="noopener noreferrer">{tr('detail_view_maps', lang)}</a>
              )}
              <a className={`${site.btn} ${s.plain}`} href={whatsappUrl(`${tr('wa_place', lang)} ${title}`)} target="_blank" rel="noopener noreferrer">{tr('place_ask', lang)}</a>
            </div>
          </div>
        </div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
