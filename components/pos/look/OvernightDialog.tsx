'use client'

import { useEffect, useRef, useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { authClient } from '@/lib/supabase-auth'
import { msg, say, t, type Msg } from '@/lib/pos-i18n'
import { drawerErrorText, drawerPinErrorText } from '@/components/pos/terminal/useCashDrawer'
import { NETWORK_TIMEOUT_MS } from '@/components/pos/terminal/helpers'
import type { Overnight } from '@/components/pos/terminal/useOvernight'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

const DATE_LANG = { en: 'en-GB', th: 'th-TH', lo: 'lo-LA' } as const

// Yesterday's shift is still open: close it, or a manager lets this day's sales go on. Both looks use it.
export function OvernightDialog({ shopId, overnight, recheck, onCleared, onCloseShift, onSkipped, onClose }: {
  shopId: string; overnight: Overnight | null
  recheck: () => Promise<boolean | undefined>; onCleared: () => void
  onCloseShift: () => void; onSkipped: (by: string | null) => void; onClose: () => void
}) {
  const { lang } = useLang()
  const [pin, setPin] = useState('')
  const [err, setErr] = useState<Msg | null>(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const typed = useRef(false)

  // another device may have closed the shift already. Not once a PIN is being typed: the payment
  // window would take the rest of the digits as money received
  useEffect(() => {
    let open = true
    void recheck().then(mustClose => { if (open && mustClose === false && !typed.current) onCleared() })
    return () => { open = false }
  }, [recheck, onCleared])

  async function skip() {
    if (inFlight.current) return
    if (pin.length !== 4) { setErr(msg('errMgrPin4')); return }
    inFlight.current = true; setBusy(true); setErr(null)
    const { data, error } = await authClient.rpc('cash_overnight_skip', { p_shop_id: shopId, p_manager_pin: pin })
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    inFlight.current = false; setBusy(false); setPin('')
    if (error) { setErr(drawerErrorText(error.message)); return }
    const r = data as { ok: boolean; error?: string; wait?: number; by?: string | null }
    if (!r.ok) { setErr(drawerPinErrorText(r)); return }
    onSkipped(r.by ?? null)
  }

  const since = overnight && new Date(overnight.opened_at).toLocaleString(DATE_LANG[lang], {
    timeZone: 'Asia/Vientiane', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <Dialog narrow ownKeys zIndex={1200} title={t('onTitle', lang)} onClose={() => { if (!busy) onClose() }}
      foot={<>
        {err && <div role="alert" className={css.alert}>{say(err, lang)}</div>}
        <button className={css.btnMain} onClick={onCloseShift} disabled={busy}>{t('onCloseShift', lang)}</button>
      </>}>
      {since && <div>{t(overnight?.opened_by ? 'onSinceBy' : 'onSince', lang, { when: since, name: overnight?.opened_by ?? '' })}</div>}
      <div className={css.sec}>{t('onDevices', lang)}</div>
      <form style={{ display: 'grid', gap: 10 }} onSubmit={e => { e.preventDefault(); void skip() }}>
        <div className={css.sec}>{t('onSkipHint', lang)}</div>
        <input className={css.field} type="password" inputMode="numeric" autoComplete="off" disabled={busy}
          aria-label={t('managerPin', lang)} placeholder={t('managerPin', lang)}
          value={pin} onChange={e => { typed.current = true; setPin(e.target.value.replace(/\D/g, '').slice(0, 4)) }} />
        <button type="submit" className={css.btn} disabled={busy}>{t(busy ? 'checkingNow' : 'onSkip', lang)}</button>
      </form>
    </Dialog>
  )
}
