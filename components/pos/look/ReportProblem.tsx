'use client'

import { useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { saidOf, say, t, type Msg, type PosWord } from '@/lib/pos-i18n'
import { REPORT_KINDS, submitReport, type ReportKind } from '@/lib/pos-report'
import { getPendingCount } from '@/lib/offline-queue'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

const KIND: Record<ReportKind, { word: PosWord; tips: PosWord[] }> = {
  print: { word: 'rpPrint', tips: ['rpPrint1', 'rpPrint2', 'rpPrint3'] },
  pay:   { word: 'rpPay',   tips: ['rpPay1', 'rpPay2'] },
  cash:  { word: 'rpCash',  tips: ['rpCash1', 'rpCash2', 'rpCash3'] },
  menu:  { word: 'rpMenu',  tips: ['rpMenu1', 'rpMenu2'] },
  slow:  { word: 'rpSlow',  tips: ['rpSlow1', 'rpSlow2'] },
  other: { word: 'rpOther', tips: ['rpOther1'] },
}

function lastPrint(): unknown {
  try { return JSON.parse(localStorage.getItem('pos_last_print_info') ?? 'null') } catch { return 'unreadable' }
}

// The same window in both looks. Nothing about a customer is added to a report.
export function ReportProblem({ shopId, employeeId, look, lastQueue, onClose }: {
  shopId: string | null; employeeId: string | null; look: string; lastQueue: number | null; onClose: () => void
}) {
  const { lang } = useLang()
  const [kind, setKind] = useState<ReportKind | null>(null)
  const [canSell, setCanSell] = useState<boolean | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Msg | null>(null)
  // number null = waiting on this device
  const [sent, setSent] = useState<{ number: number | null; waitingBills: number | string } | null>(null)
  // a second press after a failure sends the same report, not another one
  const [id] = useState(() => crypto.randomUUID())
  const w = (key: PosWord) => t(key, lang)
  const option = (on: boolean) => on ? css.btnMain : css.btn

  async function submit() {
    if (!shopId || !kind || canSell === null) return
    setBusy(true); setErr(null)
    try {
      const waitingBills = await getPendingCount().catch((e: unknown) => `unreadable: ${String(e)}`)
      const number = await submitReport({
        id, shopId, kind, canSell, note, employeeId, at: new Date().toISOString(),
        info: {
          look, lang, lastQueue, waitingBills, lastPrint: lastPrint(), online: navigator.onLine,
          screen: `${window.innerWidth}x${window.innerHeight}`, device: navigator.userAgent,
        },
      })
      setSent({ number, waitingBills })
    } catch (e) {
      setErr(saidOf(e))
    } finally {
      setBusy(false)
    }
  }

  if (sent && kind) return (
    <Dialog key="sent" ownKeys title={w('rpTitle')} onClose={onClose} foot={<button className={css.btnMain} onClick={onClose}>{w('rpBack')}</button>}>
      <div role="status">
        {sent.number === null ? (<div className={css.unsent}>
          <div className={css.alert}>{w('rpNobody')}</div>
          <div className={css.sec}>{w('rpKept')}</div>
        </div>) : (<>
          <div className={css.ok}>{w('rpSent')}</div>
          <div className={css.sec}>{w('rpNumber')}</div>
          <div className={css.reportNumber}>{sent.number}</div>
        </>)}
      </div>
      {/* Queue shows only bills the server has, so without this a sold bill would be charged twice */}
      {typeof sent.waitingBills === 'number' && sent.waitingBills > 0 && <div role="alert" className={css.alert}>{t('rpBillsWait', lang, { n: sent.waitingBills })}</div>}
      <div className={css.card}>
        <div className={css.strong}>{w('rpMeanwhile')}</div>
        <ol className={css.tips}>{KIND[kind].tips.map(tip => <li key={tip}>{w(tip)}</li>)}</ol>
      </div>
    </Dialog>
  )

  return (
    <Dialog key="form" ownKeys title={w('rpTitle')} onClose={() => { if (!busy) onClose() }} foot={<>
      {err && <div role="alert" className={css.alert}>{w('rpFailed')}<br />{say(err, lang)}</div>}
      {!shopId && <div role="alert" className={css.alert}>{w('rpNoShop')}</div>}
      <button className={css.btnMain} onClick={() => void submit()} disabled={busy || !shopId || !kind || canSell === null}>
        {w(busy ? 'saving' : !kind || canSell === null ? 'rpPickFirst' : 'rpSend')}
      </button>
    </>}>
      <div role="group" aria-label={w('rpWhat')}>
        <div className={css.groupTitle}>{w('rpWhat')}</div>
        <div className={css.two}>
          {REPORT_KINDS.map(k => <button key={k} className={option(kind === k)} aria-pressed={kind === k} onClick={() => setKind(k)}>{w(KIND[k].word)}</button>)}
        </div>
      </div>
      <div role="group" aria-label={w('rpCanSell')}>
        <div className={css.groupTitle}>{w('rpCanSell')}</div>
        <div className={css.two}>
          <button className={option(canSell === true)} aria-pressed={canSell === true} onClick={() => setCanSell(true)}>{w('rpYes')}</button>
          <button className={option(canSell === false)} aria-pressed={canSell === false} onClick={() => setCanSell(false)}>{w('rpNo')}</button>
        </div>
      </div>
      <label>
        <span className={css.groupTitle}>{w('rpNote')}</span>
        <textarea className={`${css.field} ${css.noteField}`} rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
        <span className={css.sec}>{w('rpNoteHint')}</span>
      </label>
      <div className={css.sec}>{w('rpIncluded')}</div>
    </Dialog>
  )
}
