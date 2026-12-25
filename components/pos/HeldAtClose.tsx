'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { HELD_PRACTICE, fmtLak } from '@/components/pos/terminal/helpers'
import type { HeldOrder } from '@/components/pos/terminal/types'
import css from '@/app/pos/look.module.css'

export type HeldForClose = { bills: HeldOrder[]; unread: boolean; onShow: () => void }

// While a shift is being closed: tables that have not paid. A reminder only, the shift can be closed.
export function HeldAtClose({ bills, unread, onShow }: HeldForClose) {
  const { lang } = useLang()
  const real = bills.filter(b => b.note !== HELD_PRACTICE)
  if (real.length === 0 && !unread) return null
  return (
    <div className={css.tokens}>
      <div role="status" className={css.warn}>
        <span className={css.grow}>
          {unread ? t('heldCloseUnread', lang)
            : t('heldClose', lang, { n: real.length, a: fmtLak(real.reduce((sum, b) => sum + Number(b.total_lak), 0)) })}
        </span>
        <button className={css.warnBtn} onClick={onShow}>{t('heldCloseShow', lang)}</button>
      </div>
    </div>
  )
}
