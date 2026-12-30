'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { GUIDES_OPEN } from '@/lib/open-parts'
import { whatsappUrl } from '@/lib/contact'
import { track } from '@/lib/track'
import s from './site/site.module.css'

const LANGUAGES: { code: Lang; label: string }[] = [{ code: 'th', label: 'ไทย' }, { code: 'lo', label: 'ລາວ' }, { code: 'en', label: 'EN' }]
const LINKS = [
  { href: '/destinations', label: 'nav_destinations' },
  { href: '/history', label: 'nav_history' },
  { href: '/food', label: 'nav_food' },
  ...(GUIDES_OPEN ? [{ href: '/#guide', label: 'nav_guides' }] as const : []),
  { href: '/map', label: 'nav_map' },
] as const

// `over`: transparent, on top of the homepage picture
export default function Navbar({ over = false }: { over?: boolean }) {
  const pathname = usePathname()
  const { lang, setLang } = useLang()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const links = LINKS.map(l => (
    <a key={l.href} href={l.href} className={s.link} aria-current={pathname === l.href ? 'page' : undefined} onClick={() => setOpen(false)}>{tr(l.label, lang)}</a>
  ))
  const languages = (
    <div className={s.langs}>
      {LANGUAGES.map(l => (
        <button key={l.code} type="button" className={s.lang} aria-pressed={lang === l.code} onClick={() => { if (l.code !== lang) track('lang', { l: l.code }); setLang(l.code); setOpen(false) }}>{l.label}</button>
      ))}
    </div>
  )
  const whatsapp = <a className={`${s.btn} ${over && !open ? s.light : ''}`} href={whatsappUrl(tr('wa_hello', lang))} target="_blank" rel="noopener noreferrer">{tr('nav_whatsapp', lang)}</a>

  return (
    <nav className={`site ${s.nav} ${over ? s.over : ''}`} aria-label={tr('nav_menu', lang)}>
      <div className={`${s.wrap} ${s.bar}`}>
        <a href="/" className={s.logo}><img src="/site/cat.webp?v=2" alt="" width={44} height={44} />Alan Coffee &amp; Travel</a>
        <div className={s.links}>{links}</div>
        {languages}
        {whatsapp}
        <button type="button" className={s.menuBtn} aria-expanded={open} aria-label={tr(open ? 'nav_close' : 'nav_menu', lang)} onClick={() => setOpen(!open)}>
          <svg className={s.icon} viewBox="0 0 24 24" aria-hidden><path d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'} /></svg>
        </button>
      </div>
      {open && (
        <div className={s.panel}>
          {links}
          <a href="/about" className={s.link} onClick={() => setOpen(false)}>{tr('nav_about', lang)}</a>
          <a href="/contact" className={s.link} onClick={() => setOpen(false)}>{tr('nav_contact', lang)}</a>
          {languages}
          {whatsapp}
        </div>
      )}
    </nav>
  )
}
