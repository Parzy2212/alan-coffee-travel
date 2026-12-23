'use client'
import { useMemo, useState } from 'react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import DestinationMap from '@/components/DestinationMap'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { forMap, placeTitle } from '@/lib/place-text'
import { usePlaces } from '../destinations/usePlaces'
import site from '@/components/site/site.module.css'
import s from '../destinations/places.module.css'

export default function MapClient() {
  const { lang } = useLang()
  const { places, failed, load } = usePlaces()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const pins = useMemo(() => forMap((places ?? []).filter(p => p.location_lat && p.location_lng), lang), [places, lang])

  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={site.wrap}>
        <header className={s.mapHead}>
          <h1>{tr('nav_map', lang)}</h1>
          {failed ? (
            <div role="alert">
              <p>{tr('fetch_error_msg', lang)}</p>
              <button type="button" className={s.link} onClick={() => void load()}>{tr('try_again', lang)}</button>
            </div>
          ) : places === null ? <p className={s.sec} role="status">{tr('place_loading', lang)}</p>
            : pins.length === 0 ? <p className={s.sec}>{tr('place_empty', lang)}</p>
            : (
              <ul className={s.names}>
                {pins.map(p => <li key={p.id}><button type="button" className={s.link} aria-pressed={selectedId === p.id} onClick={() => setSelectedId(p.id)}>{placeTitle(p, lang)}</button></li>)}
              </ul>
            )}
        </header>
        <div className={s.bigMap}><DestinationMap destinations={pins} lang={lang} selectedId={selectedId} onSelect={setSelectedId} /></div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
