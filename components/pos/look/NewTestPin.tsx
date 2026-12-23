'use client'

import { useLang } from '@/contexts/LanguageContext'
import { say, t } from '@/lib/pos-i18n'
import { useTestPin, type TestPinProps } from '@/components/pos/terminal/useTestPin'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

export function NewTestPin(props: TestPinProps) {
  const { lang } = useLang()
  const p = useTestPin(props)
  return (
    <Dialog narrow ownKeys title={t('testOn', lang)} onClose={() => { if (!p.loading) props.onClose() }}
      foot={<>
        {p.err && <div role="alert" className={css.alert}>{say(p.err, lang)}</div>}
        <button className={css.btnMain} onClick={() => void p.submit()} disabled={p.loading}>{t(p.loading ? 'checkingNow' : 'testOn', lang)}</button>
        <button className={css.btn} onClick={props.onClose} disabled={p.loading}>{t('cancel', lang)}</button>
      </>}>
      <div className={css.sec}>{t('testHint', lang)}</div>
      {/* a form, not a key handler: a window with its own keys lets no keydown through */}
      <form onSubmit={e => { e.preventDefault(); void p.submit() }}>
      <input data-autofocus className={css.field} type="password" inputMode="numeric" autoComplete="off" disabled={p.loading} aria-label={t('managerPin', lang)} placeholder={t('managerPin', lang)}
        value={p.pin} onChange={e => p.setPin(e.target.value)} />
      </form>
    </Dialog>
  )
}
