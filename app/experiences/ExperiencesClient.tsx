'use client'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { whatsappUrl } from '@/lib/contact'
import TripList, { TRIP_CARD_COLUMNS, type TripCard } from './TripList'
import site from '@/components/site/site.module.css'
import s from '../destinations/places.module.css'
import g from '../guides/guides.module.css'

export default function ExperiencesClient() {
  const { lang } = useLang()
  const [trips, setTrips] = useState<TripCard[]>([])
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('experiences').select(TRIP_CARD_COLUMNS).eq('status', 'active').order('featured', { ascending: false })
    if (error) {
      console.error('ExperiencesClient: failed to load trips', error)
      setFailed(true)
    } else setTrips(data as TripCard[])
  }, [])
  useEffect(() => { void load() }, [load])

  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.detail} ${g.words}`}>
        <header className={s.head}>
          <h1>{tr('exp_h1', lang)}</h1>
          <p className={s.sub}>{tr('exp_sub', lang)}</p>
          <div className={s.acts}>
            <a className={site.btn} href="/destinations">{tr('home_see_places', lang)}</a>
            <a className={s.link} href={whatsappUrl(tr('wa_hello', lang))} target="_blank" rel="noopener noreferrer">{tr('home_ask_whatsapp', lang)}</a>
          </div>
        </header>
        {failed && (
          <div className={s.note} role="alert">
            <p>{tr('fetch_error_msg', lang)}</p>
            <button type="button" className={site.btn} onClick={() => void load()}>{tr('try_again', lang)}</button>
          </div>
        )}
        {trips.length > 0 && <section className={g.block}><h2>{tr('exp_eyebrow', lang)}</h2><TripList trips={trips} lang={lang} /></section>}
      </main>
      <Footer lang={lang} />
    </div>
  )
}
