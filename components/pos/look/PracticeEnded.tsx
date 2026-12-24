'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

// Practice mode ended without anyone turning it off: the next bill is real money. Both looks use it.
// With no items the bill is cleared too: a practice customer or discount may still be on it.
export function PracticeEnded({ hasBill, onClearBill, onKeepBill }: { hasBill: boolean; onClearBill: () => void; onKeepBill: () => void }) {
  const { lang } = useLang()
  return (
    <Dialog narrow ownKeys mustAnswer zIndex={1200} title={t('peTitle', lang)} onClose={() => {}}
      foot={hasBill ? <>
        <button className={css.btnMain} onClick={onClearBill}>{t('peClear', lang)}</button>
        <button className={css.btn} onClick={onKeepBill}>{t('peKeep', lang)}</button>
      </> : <button className={css.btnMain} onClick={onClearBill}>{t('peStart', lang)}</button>}>
      <div>{t('peReal', lang)}</div>
      {hasBill && <div className={css.sec}>{t('peBill', lang)}</div>}
    </Dialog>
  )
}
