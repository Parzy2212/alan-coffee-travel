'use client'
import { useEffect } from 'react'
import Link from 'next/link'
import { reportNotFound } from '@/lib/track'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import site from '@/components/site/site.module.css'
import s from '@/components/site/info.module.css'

export default function NotFoundPage() {
  const { lang } = useLang()
  useEffect(() => { reportNotFound() }, [])
  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.main}`}>
        <h1>{tr('nf_title', lang)}</h1>
        <p className={s.sub}>{tr('nf_text', lang)}</p>
        <p style={{ margin: '32px 0 12px' }}><Link className={site.btn} href="/">{tr('nf_home', lang)}</Link></p>
        <Link className={s.link} href="/destinations">{tr('home_see_places', lang)}</Link>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
