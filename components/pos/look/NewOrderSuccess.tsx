'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { useSyncStatus } from '@/components/SyncStatus'
import { useSuccessCountdown, type OrderSuccessProps } from '@/components/pos/OrderSuccess'
import { fmtQueue } from '@/components/pos/terminal/helpers'
import { kip, num } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

export function NewOrderSuccess({ queue, total, change = 0, splitParts, onDismiss, printStatus = 'off', printError, onRetryPrint, stockWarnings = [] }: OrderSuccessProps) {
  const { lang } = useLang()
  const { pending } = useSyncStatus()
  const { count, paused } = useSuccessCountdown({ onDismiss, printStatus, stockWarnings })
  return (
    <div role="alertdialog" aria-live="polite" aria-label={t('soldOk', lang)} className={css.done}>
      <div className={css.doneIn}>
        <div className={css.pinTitle}>{t('soldOk', lang)}</div>
        <div>
          <div className={css.payNote}>{t('queueNo', lang)}</div>
          <div className={css.doneQueue}>{fmtQueue(queue)}</div>
        </div>
        <div className={css.pinTitle}>{kip(total, lang)}</div>
        {splitParts && <div className={css.payNote}>{t('cash', lang)} {num(splitParts.cash)} · {t('transferShort', lang)} {num(splitParts.transfer)}</div>}
        {change > 0 && <div><div>{t('change', lang)}</div><div className={css.doneChange}>{kip(change, lang)}</div></div>}
        {printStatus !== 'error' && <div className={css.payNote}>{t(printStatus === 'printing' ? 'printing' : printStatus === 'sent' ? 'printSent' : 'printOff', lang)}</div>}

        {pending > 0 && <div role="status" className={css.doneBox}>{t('soldWaits', lang, { n: pending })}</div>}

        {stockWarnings.length > 0 && (
          <div role="status" className={css.doneBox}>
            <div className={css.strong}>{t('stockShort', lang)}</div>
            {stockWarnings.map(w => (
              <div key={w.inventory_id} className={css.sec}>{t('stockLine', lang, { name: w.name, a: num(Number(w.needed)), b: num(Number(w.had)), u: w.unit })}</div>
            ))}
          </div>
        )}
        {printStatus === 'error' && (
          <div role="alert" className={css.doneBox}>
            <div className={`${css.strong} ${css.bad}`}>{t('printFailed', lang)}</div>
            <div className={`${css.sec} ${css.wrap}`}>{printError}</div>
            {onRetryPrint && <button className={`${css.btnMain} ${css.wide}`} style={{ marginTop: 12 }} onClick={onRetryPrint}>{t('printAgain', lang)}</button>}
          </div>
        )}
        {printStatus === 'off' && onRetryPrint && <button className={css.btn} onClick={onRetryPrint}>{t('printBill', lang)}</button>}
        <button className={css.doneBtn} onClick={onDismiss} disabled={printStatus === 'printing'}>{t('newBill', lang)}</button>
        {!paused && <div className={css.payNote}>{t('backIn', lang, { n: count })}</div>}
      </div>
    </div>
  )
}
