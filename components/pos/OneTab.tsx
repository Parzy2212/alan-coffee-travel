'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { billHasMoved, useOneTab } from '@/components/pos/terminal/useOneTab'
import { recoverSending } from '@/components/pos/terminal/sending'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

// Shows the POS in one tab of the device only, and first saves a payment that was cut off.
export function OneTab({ children }: { children: ReactNode }) {
  const { lang } = useLang()
  const { where, take } = useOneTab()
  const [ready, setReady] = useState(false)
  const [found, setFound] = useState<'none' | 'kept' | 'failed'>('none')

  useEffect(() => {
    if (where !== 'here') return
    let on = true
    void billHasMoved().then(() => on ? recoverSending() : 'none').then(result => { if (on) { setFound(result); setReady(true) } })
    return () => { on = false; setReady(false) }
  }, [where])

  if (where === 'elsewhere') return (
    <div className={`${css.tokens} ${css.root}`}>
      <div className={css.oneTab} role="status">
        <div className={css.dialogTitle}>{t('oneTabTitle', lang)}</div>
        <div className={css.wrap}>{t('oneTabWhy', lang)}</div>
        <button className={`${css.btnMain} ${css.big}`} onClick={take}>{t('oneTabHere', lang)}</button>
      </div>
    </div>
  )
  if (where === 'asking') return null
  if (!ready) return <div className={`${css.tokens} ${css.root}`}><div className={css.oneTab} role="status">{t('loading', lang)}</div></div>
  return <>
    {children}
    {found !== 'none' && (
      <div className={css.tokens}>
        <Dialog narrow ownKeys mustAnswer zIndex={1300} title={t(found === 'kept' ? 'cutTitle' : 'cutFailedTitle', lang)} onClose={() => {}}
          foot={<button className={css.btnMain} onClick={() => setFound('none')}>{t('understood', lang)}</button>}>
          <div>{t(found === 'kept' ? 'cutKept' : 'cutFailed', lang)}</div>
        </Dialog>
      </div>
    )}
  </>
}
