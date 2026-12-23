'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import InquiryForm from '@/components/site/InquiryForm'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import site from '@/components/site/site.module.css'
import s from '@/components/site/info.module.css'

export default function BecomeAGuideClient() {
  const { lang } = useLang()
  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.main}`}>
        <h1>{tr('bag_h1', lang)}</h1>
        <p className={s.sub}>{tr('bag_sub', lang)}</p>
        <p className={s.sub}>{tr('bag_private', lang)}</p>
        <div style={{ marginTop: 32 }}><InquiryForm kind="guide_application" about={tr('bag_h1', lang)} lang={lang} /></div>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
