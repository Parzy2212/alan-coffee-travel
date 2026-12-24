'use client'

import { useLang, type Lang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import css from '@/app/pos/look.module.css'

const LANGS: { code: Lang; label: string }[] = [{ code: 'th', label: 'ไทย' }, { code: 'lo', label: 'ລາວ' }, { code: 'en', label: 'EN' }]

export function LanguageButtons({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLang()
  return (
    <div className={`${css.segment} ${className}`} role="group" aria-label={t('language', lang)}>
      {LANGS.map(l => (
        <button key={l.code} aria-pressed={lang === l.code} className={lang === l.code ? css.on : ''} onClick={() => setLang(l.code)}>{l.label}</button>
      ))}
    </div>
  )
}
