'use client'

import { useEffect, useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { getPendingCount } from '@/lib/offline-queue'
import { t } from '@/lib/pos-i18n'
import css from './look.module.css'

const TRIED = 'pos_opened_after_crash'

// Shown when the whole POS fails. Without it the cashier got the error page of the travel site, with no way back.
export default function PosError() {
  const { lang } = useLang()
  // Opening again reads the same bill from this device. If that bill is what fails, only clearing it helps,
  // so that is offered, but only when opening again was tried just now. A failure hours later is a new one.
  const [tried] = useState(() => {
    try { return Date.now() - Number(sessionStorage.getItem(TRIED)) < 60_000 } catch { return true /* storage blocked: cannot tell, so offer both */ }
  })
  // Queue shows only bills the server has, so a bill sold without internet would look unpaid there
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    getPendingCount().then(setWaiting, e => console.error('[POS] waiting bills could not be counted:', e))
  }, [])

  function openAgain() {
    try { sessionStorage.setItem(TRIED, String(Date.now())) } catch { /* storage blocked: both buttons are shown */ }
    window.location.reload()
  }
  function clearBill() {
    try { localStorage.removeItem('pos_cart') } catch { /* storage blocked: no bill is kept on this device */ }
    window.location.reload()
  }

  return (
    <div className={`${css.tokens} ${css.root}`}>
      <div className={css.oneTab} role="alert">
        <div className={css.dialogTitle}>{t('crashTitle', lang)}</div>
        <div className={css.wrap}>{t('crashWhy', lang)}</div>
        {waiting > 0 && <div className={css.alert}>{t('rpBillsWait', lang, { n: waiting })}</div>}
        <button className={`${css.btnMain} ${css.big}`} onClick={openAgain}>{t('crashOpen', lang)}</button>
        {tried && <>
          <div className={css.wrap}>{t('crashAgain', lang)}</div>
          <button className={css.btn} onClick={clearBill}>{t('crashClear', lang)}</button>
        </>}
      </div>
    </div>
  )
}
