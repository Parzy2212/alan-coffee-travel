'use client'

import { useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { say, t, type PosWord } from '@/lib/pos-i18n'
import type { ReceiptLang } from '@/lib/receipt-print'
import { isDirect } from '@/lib/print/printers'
import { useDeviceSettings, type SettingsProps } from '@/components/pos/terminal/useDeviceSettings'
import { PrinterChoice } from '@/components/pos/print/PrinterChoice'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

const LOCALE = { th: 'th-TH', lo: 'lo-LA', en: 'en-GB' }
const PREVIEW_LANGS: [ReceiptLang, string][] = [['en', 'EN'], ['th', 'ไทย'], ['lo', 'ລາວ']]

export function NewSettingsPopup(props: SettingsProps) {
  const { lang } = useLang()
  const d = useDeviceSettings(props)
  const [preview, setPreview] = useState<ReceiptLang | null>(null)
  const w = (key: PosWord, vars?: Record<string, string | number>) => t(key, lang, vars)
  const option = (on: boolean) => on ? css.btnMain : css.btn

  return (
    <Dialog ownKeys title={w('settings')} onClose={props.onClose} foot={<button className={css.btnMain} onClick={d.save}>{w('save')}</button>}>
      <div className={css.card}>
        {w('setShopNote')}
        <a className={css.link} href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer">{w('openSettings')}</a>
      </div>

      <div className={css.groupTitle}>{w('setLook')}</div>
      <div className={css.two}>
        {([['classic', 'lookClassic'], ['new', 'lookNew']] as const).map(([value, word]) => (
          <button key={value} className={option(d.look === value)} aria-pressed={d.look === value} onClick={() => d.setLook(value)}>{w(word)}</button>
        ))}
      </div>
      <div className={css.sec}>{w('lookHint')}</div>

      <div className={css.groupTitle}>{w('setPrinter')}</div>
      {d.legacyPrinter && <div role="alert" className={css.alert}>{w('legacyWarn')}</div>}
      <PrinterChoice lang={lang} method={d.method} onMethod={d.setMethod} />
      <button role="switch" aria-checked={d.autoPrint} className={option(d.autoPrint)} onClick={() => d.setAutoPrint(v => !v)}>
        {w('autoPrintSwitch')}: {w(d.autoPrint ? 'switchOn' : 'switchOff')}
      </button>
      <div className={css.sec}>{w('autoPrintHint')}</div>

      {!isDirect(d.method) && (<>
        <div className={css.groupTitle}>{w('paperSize')}</div>
        <div className={css.two}>
          {(['58', '80'] as const).map(mm => <button key={mm} className={option(d.paperWidth === mm)} aria-pressed={d.paperWidth === mm} onClick={() => d.setPaperWidth(mm)}>{mm} mm</button>)}
        </div>
      </>)}

      <button className={css.btn} onClick={() => void d.test()} disabled={d.busy}>{w(d.busy ? 'printingBusy' : 'testPrintNow')}</button>
      {d.testMsg && <div role={d.testMsg.ok ? 'status' : 'alert'} className={d.testMsg.ok ? css.card : css.alert}>{say(d.testMsg.word, lang)}</div>}
      {d.lastPrint && (
        <div className={css.sec}>
          {w('lastPrintAt', { time: new Date(d.lastPrint.time).toLocaleTimeString(LOCALE[lang]) })} · {d.lastPrint.result === 'success' ? '✓' : `✗ ${d.lastPrint.error ?? ''}`}
        </div>
      )}

      <div className={css.sec}>{w('previewNote')}</div>
      <button className={css.btn} aria-expanded={!!preview} onClick={() => setPreview(p => p ? null : lang)}>{w('previewOpen')}</button>
      {preview && !isDirect(d.method) && <div className={css.sec}>{w('previewTitle', { w: d.paperWidth })}</div>}
      {preview && (<>
        <div className={css.segment}>
          {PREVIEW_LANGS.map(([value, label]) => <button key={value} aria-pressed={preview === value} onClick={() => setPreview(value)}>{label}</button>)}
        </div>
        <div style={{ overflowX: 'auto', flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: d.sampleHtml(preview) }} />
      </>)}
    </Dialog>
  )
}
