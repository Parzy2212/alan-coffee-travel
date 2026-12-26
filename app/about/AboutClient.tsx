'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { GUIDES_OPEN, ROOMS_OPEN } from '@/lib/open-parts'
import { tr } from '@/lib/translations'
import { whatsappUrl } from '@/lib/contact'
import site from '@/components/site/site.module.css'
import s from '@/components/site/info.module.css'

export default function AboutClient() {
  const { lang } = useLang()
  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.main}`}>
        <h1>{tr('nav_about', lang)}</h1>
        <p className={s.sub}>{tr('about_intro', lang)}</p>
        <div className={s.cols}>
          <img className={s.photo} src="/site/sae-pong-lai.webp" alt={tr('home_place_title', lang)} />
          <ul className={s.facts}>
            <li>
              <h2>{tr('about_places', lang)}</h2>
              <p>{tr('about_places_text', lang)}</p>
              <a className={s.link} href="/destinations">{tr('about_places_link', lang)}</a>
            </li>
            {GUIDES_OPEN && <li>
              <h2>{tr('about_guide', lang)}</h2>
              <p>{tr('about_guide_text', lang)}</p>
            </li>}
            <li>
              <h2>{tr('about_cafe', lang)}</h2>
              <p>{tr('about_cafe_text', lang)}</p>
            </li>
            {ROOMS_OPEN && <li>
              <p>{tr('about_rooms_text', lang)} <a className={s.link} href={whatsappUrl(tr('wa_room', lang))} target="_blank" rel="noopener noreferrer">{tr('about_rooms_link', lang)}</a></p>
            </li>}
          </ul>
        </div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
