'use client'

import { useEffect } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { HELD_PRACTICE, fmtLak } from '@/components/pos/terminal/helpers'
import type { HeldOrder } from '@/components/pos/terminal/types'
import css from '@/app/pos/look.module.css'

export type HeldForClose = { bills: HeldOrder[]; unread: boolean; reload: () => void; onShow: () => void }

// While a shift is being closed: tables that have not paid. A reminder only, the shift can be closed.
// `busy`: the count or the close is being saved, and its answer must still find the window.
export function HeldAtClose({ bills, unread, reload, onShow, busy }: HeldForClose & { busy: boolean }) {
  const { lang } = useLang()
  // on each step: another tablet may have held or sold one while the money was counted
  useEffect(() => { reload() }, [reload])
  const real = bills.filter(b => b.note !== HELD_PRACTICE)
  if (real.length === 0 && !unread) return null
  return (
    <div className={css.tokens}>
      <div role="status" className={css.warn}>
        <span className={css.grow}>
          {unread ? t('heldCloseUnread', lang)
            : t('heldClose', lang, { n: real.length, a: fmtLak(real.reduce((sum, b) => sum + Number(b.total_lak), 0)) })}
        </span>
        <button className={css.warnBtn} onClick={onShow} disabled={busy}>{t('heldCloseShow', lang)}</button>
      </div>
    </div>
  )
}
