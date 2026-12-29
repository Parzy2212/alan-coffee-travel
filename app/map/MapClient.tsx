'use client'
import { useMemo, useRef, useState } from 'react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import DestinationMap from '@/components/DestinationMap'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { forMap, placeTitle } from '@/lib/place-text'
import { tripLine } from '@/content/place-guides'
import { usePlaces } from '../destinations/usePlaces'
import site from '@/components/site/site.module.css'
import s from '../destinations/places.module.css'

export default function MapClient() {
  const { lang } = useLang()
  const { places, failed, load } = usePlaces()
  const [selected, setSelected] = useState<{ id: string } | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const pins = useMemo(() => forMap((places ?? []).filter(p => p.location_lat && p.location_lng), lang), [places, lang])

  const map = useRef<HTMLDivElement>(null)

  function show(id: string) {
    setSelected({ id })
    map.current?.scrollIntoView({ block: 'nearest' })
  }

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
            : <p className={s.sec}>{tr('place_map_sub', lang)}</p>}
          {lang === 'lo' && <p className={s.sec}>{tr('place_lao_unchecked', lang)}</p>}
        </header>
        <div className={s.mapSplit}>
          {pins.length > 0 && (
            <ul className={s.names}>
              {pins.map(p => (
                <li key={p.id}>
                  <button type="button" className={s.name} aria-pressed={openId === p.id} onClick={() => show(p.id)}>
                    <span>{placeTitle(p, lang)}</span>
                    <span className={s.trip}>{tripLine(p.slug, lang)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className={s.bigMap} ref={map}><DestinationMap destinations={pins} lang={lang} selected={selected} onOpen={setOpenId} /></div>
        </div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
