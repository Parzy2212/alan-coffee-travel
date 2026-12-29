'use client'
import { useMemo, useRef, useState } from 'react'
import { matchesSearch } from '@/lib/search'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import DestinationMap from '@/components/DestinationMap'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { forMap, placeRegion, placeText, placeTitle } from '@/lib/place-text'
import { tripLine } from '@/content/place-guides'
import { usePlaces } from './usePlaces'
import { smallPhoto } from '@/lib/small-photo'
import site from '@/components/site/site.module.css'
import s from './places.module.css'

const FILTERS_FROM = 12 // fewer places than this are quicker to look through than to search

export default function DestinationsClient() {
  const { lang } = useLang()
  const { places, failed, load } = usePlaces()
  const [search, setSearch] = useState('')
  const [province, setProvince] = useState('all')
  const [selected, setSelected] = useState<{ id: string } | null>(null)
  const map = useRef<HTMLDivElement>(null)

  const provinces = useMemo(() => [...new Set((places ?? []).flatMap(p => p.region ?? []))].sort(), [places])
  const shown = useMemo(
    () => (places ?? []).filter(p => (!search || matchesSearch(p, search)) && (province === 'all' || p.region === province)),
    [places, search, province],
  )

  const pins = useMemo(() => forMap(shown, lang), [shown, lang])

  function showOnMap(id: string) {
    setSelected({ id })
    map.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={site.wrap}>
        <header className={s.head}>
          <h1>{tr('nav_destinations', lang)}</h1>
          <p className={s.sub}>{tr('place_sub', lang)}</p>
          {lang === 'lo' && <p className={s.sec}>{tr('place_lao_unchecked', lang)}</p>}
        </header>

        {places && places.length >= FILTERS_FROM && (
          <div className={s.filters}>
            <input type="search" placeholder={tr('dest_search_ph', lang)} aria-label={tr('dest_search_ph', lang)} value={search} onChange={e => setSearch(e.target.value)} />
            <select value={province} onChange={e => setProvince(e.target.value)} aria-label={tr('dest_all_provinces', lang)}>
              <option value="all">{tr('dest_all_provinces', lang)}</option>
              {provinces.map(p => <option key={p} value={p}>{placeRegion({ region: p }, lang)}</option>)}
            </select>
          </div>
        )}

        <div className={s.split}>
          {failed ? (
            <div className={s.note} role="alert">
              <p>{tr('fetch_error_msg', lang)}</p>
              <button type="button" className={site.btn} onClick={() => void load()}>{tr('try_again', lang)}</button>
            </div>
          ) : places === null ? (
            <div className={s.wait} role="status" aria-label={tr('place_loading', lang)} />
          ) : shown.length === 0 ? (
            <div className={s.note}>
              <p>{tr(places.length ? 'dest_no_results' : 'place_empty', lang)}</p>
              {places.length > 0 && <p className={s.sec}>{tr('dest_no_results_sub', lang)}</p>}
            </div>
          ) : (
            <ul className={s.list}>
              {shown.map(p => {
                const text = placeText(p, lang, true)
                const trip = tripLine(p.slug, lang)
                return (
                  <li key={p.id}>
                    {p.image_urls?.[0] && <a href={`/destinations/${p.slug}`} tabIndex={-1} aria-hidden><img className={s.photo} src={smallPhoto(p.image_urls[0])} alt="" loading="lazy" /></a>}
                    <h2><a href={`/destinations/${p.slug}`}>{placeTitle(p, lang)}</a></h2>
                    {p.region && <p className={s.sec}>{placeRegion(p, lang)}</p>}
                    {trip && <p className={s.trip}>{trip}</p>}
                    {text && <p lang={text.lang}>{text.text}</p>}
                    <div className={s.acts}>
                      <a className={site.btn} href={`/destinations/${p.slug}`}>{tr('place_details', lang)}</a>
                      {p.location_lat && p.location_lng && <button type="button" className={s.link} onClick={() => showOnMap(p.id)}>{tr('place_on_map', lang)}</button>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <div className={s.map} ref={map}>
            <DestinationMap destinations={pins} lang={lang} selected={selected} />
          </div>
        </div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
