'use client'

import { useRef } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { PlaceLinks } from '@/components/AppNav'
import { useSoloMode } from '@/lib/solo-mode'
import { useDialog } from '@/components/pos/look/use-dialog'
import { Icon } from '@/components/pos/look/icons'
import css from '@/app/pos/look.module.css'

export function NewAppMenu({ onClose }: { onClose: () => void }) {
  const { lang } = useLang()
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, true, onClose)
  const { solo } = useSoloMode()
  return (
    <div className={css.drawerShade} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('mainMenu', lang)} className={`${css.drawer} ${css.sideMenu}`}>
        <div className={css.dialogHead}>
          <div className={`${css.grow} ${css.dialogTitle}`}>{t('mainMenu', lang)}</div>
          <button className={css.icon} onClick={onClose} aria-label={t('close', lang)}><Icon name="close" /></button>
        </div>
        <nav aria-label={t('mainMenu', lang)} className={css.sideLinks}><PlaceLinks solo={solo} /></nav>
      </div>
    </div>
  )
}
