'use client'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import site from './site.module.css'
import s from './info.module.css'

// The error.tsx of pages whose row could not be loaded, and of anything else that fails (app/error.tsx).
export default function LoadError() {
  const { lang } = useLang()
  return (
    <div className={`site ${s.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${s.main}`} role="alert">
        <h1>{tr('fetch_error_msg', lang)}</h1>
        <p><button type="button" className={s.link} onClick={() => window.location.reload()}>{tr('try_again', lang)}</button></p>
        <p><Link className={s.link} href="/">{tr('nf_home', lang)}</Link></p>
      </main>
      <Footer lang={lang} />
    </div>
  )
}
