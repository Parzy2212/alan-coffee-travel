'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { GUIDES_OPEN, ROOMS_OPEN } from '@/lib/open-parts'
import { tr } from '@/lib/translations'
import { PLACE_SLUG, type HomeData } from '@/lib/home-data'
import { SOURCES } from '@/content/stories'
import { FACEBOOK_NAME, FACEBOOK_URL, PHONE, PHONE_LABEL, whatsappUrl } from '@/lib/contact'
import site from './site/site.module.css'
import s from './site/home.module.css'

function Icon({ d }: { d: string }) {
  return <svg className={site.icon} viewBox="0 0 24 24" aria-hidden><path d={d} /></svg>
}
const PIN = 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
const WALK = 'M13 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM10 21l2-6-3-3 1-5 4 1 2 3 3 1M12 15l3 6M9 8l-3 2v3'
const NO_SIGNAL = 'M2 20h.01M7 20v-4M12 20v-8M17 20v-8M22 4v16M2 2l20 20'
const MESSAGE = 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z'

export default function HomeClient({ data }: { data: HomeData }) {
  const { lang } = useLang()
  return (
    <div className={`site ${s.page}`}>
      <Navbar over />
      <main>
        <header className={s.hero}>
          <img className={s.heroImg} src={data.heroImageUrl ?? '/site/hero-waterfall.webp'} alt="" fetchPriority="high" />
          <div className={s.shade} />
          <div className={`${site.wrap} ${s.heroText}`}>
            <div><h1>{tr('home_title', lang)}</h1><p>{tr('home_sub', lang)}</p></div>
            <div className={s.acts}>
              <a className={`${site.btn} ${site.light}`} href="/destinations">{tr('home_see_places', lang)}</a>
              <a className={s.more} href="/map">{tr('home_open_map', lang)}</a>
            </div>
          </div>
        </header>

        {data.placeOnline && (
          <section className={s.place}>
            <img className={s.placeImg} src="/site/sae-pong-lai.webp" alt={tr('home_place_title', lang)} loading="lazy" />
            <div className={s.placeText}>
              <h2>{tr('home_place_title', lang)}</h2>
              <p>{tr('home_place_text', lang)}</p>
              <ul className={s.facts}>
                <li><Icon d={PIN} />{tr('home_place_where', lang)}</li>
                <li><Icon d={WALK} />{tr('home_place_walk', lang)}</li>
                <li><Icon d={NO_SIGNAL} />{tr('home_place_signal', lang)}</li>
              </ul>
              <a className={`${site.btn} ${site.light}`} href={`/destinations/${PLACE_SLUG}`}>{tr('home_place_how', lang)}</a>
            </div>
          </section>
        )}

        <section id="history" className={s.section}>
          <div className={`${site.wrap} ${s.history}`}>
            <div><h2>{tr('home_history_title', lang)}</h2><p>{tr('home_history_sub', lang)}</p><a href="/history">{tr('home_history_more', lang)}</a></div>
            <div>
              {(['stupa', 'trail', 'rivers'] as const).map(k => (
                <article key={k}>
                  <h3>{tr(`home_${k}_title`, lang)}</h3>
                  <p>{tr(`home_${k}_text`, lang)}</p>
                  <a href={SOURCES.tourismLaos.url} target="_blank" rel="noopener noreferrer">{tr('home_source', lang)}</a>
                  {k === 'trail' && ([['canada', 'home_trail_safety'], ['uk', 'home_trail_safety_uk']] as const).map(([id, label]) => (
                    <div key={id}><a href={SOURCES[id].url} target="_blank" rel="noopener noreferrer">{tr(label, lang)}</a></div>
                  ))}
                </article>
              ))}
            </div>
          </div>
        </section>
        <img className={s.river} src="/site/river.webp" alt={tr('home_river_alt', lang)} width={1600} height={1066} loading="lazy" />

        <section id="guide" className={`${s.section} ${s.guide}`}>
          <div className={`${site.wrap} ${s.two}`}>
            <div>
              <h2>{tr('home_who_title', lang)}</h2>
              <p>{tr('home_who_text', lang)}</p>
              <div className={`${s.acts} ${s.guideActs}`}>
                <a className={`${site.btn} ${site.light}`} href={whatsappUrl(tr('wa_hello', lang))} target="_blank" rel="noopener noreferrer"><Icon d={MESSAGE} />{tr('home_ask_whatsapp', lang)}</a>
                {GUIDES_OPEN && <a className={s.more} href="/become-a-guide">{tr('footer_join', lang)}</a>}
              </div>
            </div>
            <ul className={s.ways}>
              <li>{tr('home_tours_text', lang)}</li>
              <li><a href={`tel:${PHONE}`}>{PHONE_LABEL}</a></li>
              <li><a href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer">Facebook: {FACEBOOK_NAME}</a></li>
            </ul>
          </div>
        </section>

        {ROOMS_OPEN && data.airbnbUrl && (
          <section className={s.stay}>
            <div className={site.wrap}>
              <div><h2>{tr('home_stay_title', lang)}</h2><p>{tr('home_stay_text', lang)}</p></div>
              <a className={site.btn} href={data.airbnbUrl} target="_blank" rel="noopener noreferrer">{tr('home_stay_button', lang)}</a>
            </div>
          </section>
        )}
      </main>
      <Footer lang={lang} />
    </div>
  )
}
