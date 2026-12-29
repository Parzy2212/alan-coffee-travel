'use client'

import { useEffect } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { useSyncStatus } from '@/components/SyncStatus'
import { untilTime, type TestModeBannerProps } from '@/components/pos/TestModeBanner'
import { FALLBACK_SHOWN_MS, type PrintFallbackProps } from '@/components/pos/terminal/PrintFallbackToast'
import { useClock } from '@/components/pos/terminal/PosClockDisplay'
import { Icon } from '@/components/pos/look/icons'
import css from '@/app/pos/look.module.css'

export function NewTestBanner({ until, onDisable }: TestModeBannerProps) {
  const { lang } = useLang()
  return (
    <div role="status" className={css.warn}>
      <span className={`${css.grow} ${css.strong}`}>{t('testStrip', lang, { t: untilTime(until) })}</span>
      <button className={css.warnBtn} onClick={onDisable}>{t('testOff', lang)}</button>
    </div>
  )
}

export function NewPrintFallback({ lang: printed, onDismiss, onDismissAlways }: PrintFallbackProps) {
  const { lang } = useLang()
  useEffect(() => {
    const timer = setTimeout(onDismiss, FALLBACK_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [onDismiss])
  return (
    <div role="status" className={`${css.warn} ${css.toast}`}>
      <Icon name="print" />
      <span className={css.grow}>{t(printed === 'th' ? 'noThaiPrint' : 'noLaoPrint', lang)}</span>
      <button className={css.warnBtn} onClick={onDismissAlways}>{t('dontShow', lang)}</button>
      <button className={css.icon} onClick={onDismiss} aria-label={t('close', lang)}><Icon name="close" /></button>
    </div>
  )
}

export function NewSyncStatus({ onOpen }: { onOpen?: () => void }) {
  const { lang } = useLang()
  const { online, pending } = useSyncStatus()
  if (online && pending === 0) return null
  const said = <span role="status" className={`${css.sync} ${online ? '' : css.syncOff}`}>{online ? t('toSend', lang, { n: pending }) : t('noNet', lang)}{!online && pending > 0 && ` · ${pending}`}</span>
  return onOpen && pending > 0 ? <button className={css.syncBtn} onClick={onOpen}>{said}</button> : said
}

export function NewClock() {
  const { date, time } = useClock()
  return <span className={css.row}><span className={css.sec}>{date}</span><span className={css.strong}>{time}</span></span>
}
