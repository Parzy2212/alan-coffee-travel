'use client'

import { useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import css from './look.module.css'

const TRIED = 'pos_opened_after_crash'

// Shown when the whole POS fails. Without it the cashier got the error page of the travel site, with no way back.
export default function PosError() {
  const { lang } = useLang()
  // Opening again reads the same bill from this device. If that bill is what fails, only clearing it helps,
  // so that is offered, but only after opening again was tried.
  const [tried] = useState(() => {
    try { return sessionStorage.getItem(TRIED) !== null } catch { return true /* storage blocked: cannot tell, so offer both */ }
  })

  function openAgain() {
    try { sessionStorage.setItem(TRIED, '1') } catch { /* storage blocked: both buttons are shown */ }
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
        <button className={`${css.btnMain} ${css.big}`} onClick={openAgain}>{t('crashOpen', lang)}</button>
        {tried && <>
          <div className={css.wrap}>{t('crashAgain', lang)}</div>
          <button className={css.btn} onClick={clearBill}>{t('crashClear', lang)}</button>
        </>}
      </div>
    </div>
  )
}
