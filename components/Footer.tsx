import { tr } from '@/lib/translations'
import { GUIDES_OPEN } from '@/lib/guides-open'
import type { Lang } from '@/contexts/LanguageContext'
import s from './site/site.module.css'

// `paddingBottom`: more on pages with a fixed bar at the bottom of the phone screen, so the bar does not cover the links.
export default function Footer({ lang, paddingBottom = 40 }: { lang: Lang; paddingBottom?: number }) {
  return (
    <footer className={`site ${s.footer}`} style={{ paddingBottom }}>
      <div className={s.wrap}>
        <span>{tr('footer_name', lang)}</span>
        <a href="/about">{tr('nav_about', lang)}</a>
        {GUIDES_OPEN && <a href="/guides">{tr('nav_guides', lang)}</a>}
        <a href="/contact">{tr('nav_contact', lang)}</a>
        {GUIDES_OPEN && <a href="/become-a-guide">{tr('footer_join', lang)}</a>}
        <a href="/pos-product">{tr('footer_staff', lang)}</a>
      </div>
    </footer>
  )
}
