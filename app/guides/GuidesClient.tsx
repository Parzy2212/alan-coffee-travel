'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { whatsappUrl } from '@/lib/contact'
import { GUIDE_COLUMNS } from '@/lib/guide-columns'
import { guideBio, guideFacts, guideLanguages, guideName, guidePhoto, type Guide } from '@/lib/guide-text'
import { placeRegion } from '@/lib/place-text'
import { LANGUAGES, SPECIALTIES, wordIn } from '@/lib/guide-words'
import site from '@/components/site/site.module.css'
import s from '../destinations/places.module.css'
import g from './guides.module.css'

const FILTERS_FROM = 7 // fewer guides than this are quicker to look through than to search

export default function GuidesClient() {
  const { lang } = useLang()
  const [guides, setGuides] = useState<Guide[] | null>(null) // null while loading
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [province, setProvince] = useState('all')
  const [language, setLanguage] = useState('all')

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('guides').select(GUIDE_COLUMNS).or('status.eq.active,active.eq.true').order('featured', { ascending: false })
    if (error) {
      console.error('GuidesClient: failed to load guides', error)
      setFailed(true)
    } else setGuides(data as Guide[])
  }, [])
  useEffect(() => { void load() }, [load])

  const provinces = useMemo(() => [...new Set((guides ?? []).flatMap(x => x.province ?? []))].sort(), [guides])
  const languages = useMemo(() => [...new Set((guides ?? []).flatMap(guideLanguages))].sort(), [guides])
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase()
    return (guides ?? []).filter(x =>
      (province === 'all' || x.province === province) &&
      (language === 'all' || guideLanguages(x).includes(language)) &&
      [x.name, guideName(x, 'en'), x.province, x.bio, x.bio_en, x.bio_th, x.bio_lo, ...(x.specialties ?? []).flatMap(w => [w, wordIn(SPECIALTIES, w, lang)]), placeRegion({ region: x.province }, lang)].join(' ').toLowerCase().includes(words))
  }, [guides, search, province, language, lang])

  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${g.words}`}>
        <header className={s.head}>
          <h1>{tr('nav_guides', lang)}</h1>
          <p className={s.sub}>{tr('guides_sub', lang)}</p>
          <a className={s.link} href="/become-a-guide">{tr('footer_join', lang)}</a>
        </header>

        {guides && guides.length >= FILTERS_FROM && (
          <div className={s.filters}>
            <input type="search" placeholder={tr('guides_search', lang)} aria-label={tr('guides_search', lang)} value={search} onChange={e => setSearch(e.target.value)} />
            <select value={province} onChange={e => setProvince(e.target.value)} aria-label={tr('dest_all_provinces', lang)}>
              <option value="all">{tr('dest_all_provinces', lang)}</option>
              {provinces.map(p => <option key={p} value={p}>{placeRegion({ region: p }, lang)}</option>)}
            </select>
            <select value={language} onChange={e => setLanguage(e.target.value)} aria-label={tr('guides_all_languages', lang)}>
              <option value="all">{tr('guides_all_languages', lang)}</option>
              {languages.map(l => <option key={l} value={l}>{wordIn(LANGUAGES, l, lang)}</option>)}
            </select>
          </div>
        )}

        {failed ? (
          <div className={s.note} role="alert">
            <p>{tr('fetch_error_msg', lang)}</p>
            <button type="button" className={site.btn} onClick={() => void load()}>{tr('try_again', lang)}</button>
          </div>
        ) : guides === null ? (
          <div className={s.note} role="status"><p className={s.sec}>{tr('guides_loading', lang)}</p></div>
        ) : shown.length === 0 ? (
          <div className={s.note}>
            <p>{tr(guides.length ? 'guides_no_results' : 'guides_empty', lang)}</p>
            {guides.length > 0 && <p className={s.sec}>{tr('dest_no_results_sub', lang)}</p>}
          </div>
        ) : (
          <ul className={g.rows}>
            {shown.map(x => {
              const name = guideName(x, lang), photo = guidePhoto(x), bio = guideBio(x, lang), href = x.slug && `/guides/${x.slug}`
              return (
                <li key={x.id} className={g.row}>
                  {photo && <img className={g.face} src={photo} alt="" loading="lazy" />}
                  <div>
                    <h2 className={g.name}>{href ? <a href={href}>{name}</a> : name}</h2>
                    <p className={s.sec}>{guideFacts(x, lang).join(' · ')}</p>
                    {bio && <p className={g.short} lang={bio.lang}>{bio.text}</p>}
                    <div className={s.acts}>
                      {href
                        ? <a className={site.btn} href={href}>{tr('place_details', lang)}</a>
                        : <a className={site.btn} href={whatsappUrl(`${tr('wa_place', lang)} ${name}`)} target="_blank" rel="noopener noreferrer">{tr('gp_contact', lang)}</a>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </main>
      <Footer lang={lang} />
    </div>
  )
}
