'use client'

import { useRef, type ReactNode } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { useDialog } from '@/components/pos/look/use-dialog'
import { Icon } from '@/components/pos/look/icons'
import css from '@/app/pos/look.module.css'

// White box over a shaded screen: title, scrolling body, fixed foot. A tap on the shade closes it.
// ownKeys: for a dialog the POS shortcuts do not know (see useDialog).
// mustAnswer: no close button and no tap outside; only its own buttons end it.
export function Dialog({ title, sub, picture, onClose, children, foot, narrow, wide, zIndex, ownKeys, mustAnswer, returnFocus }: {
  title: ReactNode; sub?: ReactNode; picture?: ReactNode; onClose: () => void
  children?: ReactNode; foot?: ReactNode; narrow?: boolean; wide?: boolean; zIndex?: number; ownKeys?: boolean; mustAnswer?: boolean; returnFocus?: () => boolean
}) {
  const { lang } = useLang()
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, true, ownKeys ? onClose : undefined, returnFocus)
  return (
    <div className={css.shade} style={{ zIndex }} onClick={e => { if (e.target === e.currentTarget && !mustAnswer) onClose() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className={`${css.dialog} ${narrow ? css.narrow : wide ? css.dialogWide : ''}`}>
        <div className={css.dialogHead}>
          {picture}
          <div className={css.grow}>
            <div className={css.dialogTitle}>{title}</div>
            {sub && <div className={css.sec}>{sub}</div>}
          </div>
          {!mustAnswer && <button className={css.icon} onClick={onClose} aria-label={t('close', lang)}><Icon name="close" /></button>}
        </div>
        {children && <div className={css.dialogBody}>{children}</div>}
        {foot && <div className={css.dialogFoot}>{foot}</div>}
      </div>
    </div>
  )
}
