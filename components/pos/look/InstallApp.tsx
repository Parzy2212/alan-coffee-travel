'use client'

import { useState } from 'react'
import { t, type PosWord } from '@/lib/pos-i18n'
import { useLang } from '@/contexts/LanguageContext'
import { installNow, thisDevice, useInstallOffer, type Device } from '@/lib/install-app'
import { Dialog } from '@/components/pos/look/Dialog'
import { QrImage } from '@/components/QrImage'
import css from '@/app/pos/look.module.css'

const DEVICES: { id: Device; word: PosWord; steps: PosWord[] }[] = [
  { id: 'android', word: 'inAndroid', steps: ['inAndroid1', 'inAndroid2', 'inAndroid3'] },
  { id: 'ios', word: 'inIos', steps: ['inIos1', 'inIos2', 'inIos3'] },
  { id: 'pc', word: 'inPc', steps: ['inPc1', 'inPc2', 'inPc3'] },
]

// How to put the POS on a phone, an iPad or a computer. One press where the browser can do it, the steps where it cannot.
export function InstallApp({ onClose }: { onClose: () => void }) {
  const { lang } = useLang()
  const [mine] = useState(thisDevice)
  const [device, setDevice] = useState(mine)
  const [done, setDone] = useState(false)
  const offered = useInstallOffer()
  const here = device === mine
  const { steps } = DEVICES.find(d => d.id === device)!
  const url = `${window.location.origin}/login`

  return (
    <Dialog title={t('install', lang)} sub={t('inWhy', lang)} onClose={onClose} ownKeys>
      <div className={css.segment} style={{ gridAutoColumns: 'auto' }} role="group" aria-label={t('inWhich', lang)}>
        {DEVICES.map(d => (
          <button key={d.id} aria-pressed={device === d.id} className={device === d.id ? css.on : ''} onClick={() => setDevice(d.id)}>{t(d.word, lang)}</button>
        ))}
      </div>
      {here && done ? <div role="status">{t('inDone', lang)}</div>
        : here && offered ? <button className={css.btnMain} onClick={() => void installNow().then(setDone)}>{t('inNow', lang)}</button>
        : (
          <>
            {!here && device !== 'pc' && (
              <div style={{ display: 'grid', justifyItems: 'center', gap: 8, textAlign: 'center' }}>
                <QrImage text={url} label={t('inScan', lang)} style={{ width: 168 }} />
                <div>{t('inScan', lang)}</div>
              </div>
            )}
            <ol style={{ margin: 0, paddingLeft: 24, listStyle: 'decimal', display: 'grid', gap: 10 }}>
              {steps.map(s => <li key={s}>{t(s, lang, { url: url.replace(/^https?:\/\//, '') })}</li>)}
            </ol>
          </>
        )}
    </Dialog>
  )
}
