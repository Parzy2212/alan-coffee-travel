'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { useSyncStatus } from '@/components/SyncStatus'
import { fmtQueue } from '@/components/pos/terminal/helpers'
import { reasonWord, type StuckArgs, type StuckSummary } from '@/components/pos/terminal/useStuckBills'
import type { PaymentMethod } from '@/components/pos/terminal/types'
import { kip, noteText, PAY_WORD } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

// Bills sold without internet. The queue and today's bills come from the server, so there they are missing until they are sent.
export function WaitingBills() {
  const { lang } = useLang()
  const { bills } = useSyncStatus()
  if (bills.length === 0) return null
  return (
    <section aria-label={t('waitHere', lang)} className={css.waitHere}>
      <div className={css.part}><span>{t('waitHere', lang)}</span><span>{bills.length}</span></div>
      {bills.some(o => !o.rejected) && <div className={`${css.sec} ${css.waitNote}`}>{t('waitHereNote', lang)}</div>}
      {bills.map(o => {
        const args = (o.payload.args ?? {}) as StuckArgs, items = ((o.payload.summary ?? {}) as StuckSummary).items ?? []
        const pay = PAY_WORD[args.p_payment_method as PaymentMethod]
        return (
          <div key={o.id} className={css.entry}>
            <div className={css.row}>
              <span className={css.number}>{args.p_queue_number ? fmtQueue(args.p_queue_number) : '—'}</span>
              <span className={css.grow} />
              {args.p_expected_total !== undefined && <span className={css.strong}>{kip(args.p_expected_total, lang)}</span>}
              {pay && <span className={css.sec}>{t(pay, lang)}</span>}
            </div>
            <div className={`${css.sec} ${css.wrap}`}>{items.map(i => `${i.qty}× ${i.name}${i.note ? ` (${noteText(i.note, lang)})` : ''}`).join(', ')}</div>
            {o.rejected && <div className={`${css.bad} ${css.wrap}`}>{t('waitRefused', lang)} {t('causeIs', lang)} {t(reasonWord(o.rejected), lang)}</div>}
          </div>
        )
      })}
    </section>
  )
}
