'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { ROOMS_OPEN } from '@/lib/open-parts'
import { tr } from '@/lib/translations'
import { FACEBOOK_NAME, FACEBOOK_URL, PHONE, PHONE_LABEL, whatsappUrl } from '@/lib/contact'
import site from '@/components/site/site.module.css'
import s from '@/components/site/info.module.css'

export default function ContactClient() {
  const { lang } = useLang()
  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.main}`}>
        <h1>{tr('contact_title', lang)}</h1>
        <p className={s.sub}>{tr(ROOMS_OPEN ? 'contact_intro_rooms' : 'contact_intro', lang)}</p>
        <div className={s.cols}>
          <ul className={s.facts}>
            <li>
              <h2>WhatsApp</h2>
              <p>{PHONE_LABEL}</p>
              <a className={site.btn} style={{ marginTop: 12 }} href={whatsappUrl(tr('wa_hello', lang))} target="_blank" rel="noopener noreferrer">{tr('contact_whatsapp', lang)}</a>
            </li>
            <li>
              <h2>{tr('contact_call', lang)}</h2>
              <a className={s.link} href={`tel:${PHONE}`}>{PHONE_LABEL}</a>
            </li>
            <li>
              <h2>Facebook</h2>
              <a className={s.link} href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer">{FACEBOOK_NAME}</a>
            </li>
            <li>
              <h2>{tr('contact_where', lang)}</h2>
              <p>{tr('contact_where_text', lang)}</p>
            </li>
          </ul>
        </div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
