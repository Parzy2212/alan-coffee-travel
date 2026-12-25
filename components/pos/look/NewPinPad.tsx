'use client'

import { useRef, useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { usePinPad, PIN_LENGTH, type PinPadProps } from '@/components/pos/terminal/usePinPad'
import { LanguageButtons } from '@/components/pos/look/LanguageButtons'
import { Dialog } from '@/components/pos/look/Dialog'
import { useDialog } from '@/components/pos/look/use-dialog'
import { NewSyncStatus } from '@/components/pos/look/Strips'
import cat from '@/components/pos/cat.png'
import css from '@/app/pos/look.module.css'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'] as const

export function NewPinPad(props: PinPadProps) {
  const { lang } = useLang()
  const { pin, status, employeeName, shake, problem, handleKey } = usePinPad(props)
  const [forgotOpen, setForgotOpen] = useState(false)
  const busy = status === 'checking' || status === 'success'
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref)
  const filled = status === 'error' ? css.wrong : css.full
  return (
    <div ref={ref} tabIndex={-1} className={css.pin}>
      <div className={css.pinIn}>
        <LanguageButtons className={css.pinLang} />
        <img src={cat.src} alt="Alan" className={css.pinCat} />
        <div>
          <div className={css.pinTitle}>{status === 'success' ? t('hello', lang, { name: employeeName }) : t('welcome', lang)}</div>
          <div className={css.sec}>{t('enterPin', lang)}</div>
        </div>
        <div className={`${css.dots} ${shake ? css.shake : ''}`} role="img" aria-label={`${pin.length}/${PIN_LENGTH}`}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => <i key={i} className={i < pin.length ? filled : ''} />)}
        </div>
        <div aria-live="polite" style={{ minHeight: 24 }}>
          {status === 'error' && <span role="alert" className={css.bad}>{problem ?? t('wrongPin', lang)}</span>}
          {status === 'idle' && <NewSyncStatus />}
          {status === 'checking' && <span className={css.sec}>{t('checking', lang)}</span>}
        </div>
        <div className={`${css.keys} ${css.pinKeys}`}>
          {KEYS.map(key => key === ''
            ? <span key="gap" />
            : <button key={key} onClick={() => handleKey(key)} disabled={busy}>{key === '⌫' ? t('del', lang) : key}</button>)}
        </div>
        {status !== 'success' && <button className={css.btnQuiet} onClick={() => setForgotOpen(true)}>{t('forgotPin', lang)}</button>}
      </div>
      {forgotOpen && (
        <Dialog narrow ownKeys title={t('forgotPin', lang)} onClose={() => setForgotOpen(false)}
          foot={<button className={css.btnMain} onClick={() => setForgotOpen(false)}>{t('understood', lang)}</button>}>
          {t('forgotHelp', lang)}
        </Dialog>
      )}
    </div>
  )
}
