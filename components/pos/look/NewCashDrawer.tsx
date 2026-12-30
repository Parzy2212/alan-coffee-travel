'use client'

import type { ReactNode } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { say, t, type PosWord } from '@/lib/pos-i18n'
import { isAutoPrintOn } from '@/lib/thermal-printer'
import { HeldAtClose, type HeldForClose } from '@/components/pos/HeldAtClose'
import { DRAWER_KEYS, IN_CATEGORIES, OUT_CATEGORIES, useCashDrawer, type Field } from '@/components/pos/terminal/useCashDrawer'
import { DEPOSIT_CATEGORY, cashBeforeOpen, dateTime, fmt, sign, splitPaidOut, time } from '@/lib/print/shift-summary'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

// the database keeps the Thai words; only what is shown is translated
const CATEGORY_WORD: Record<string, PosWord> = { 'ซื้อน้ำแข็ง': 'cIce', 'ซื้อนม/วัตถุดิบ': 'cSupplies', 'ค่าส่งของ': 'cDelivery', [DEPOSIT_CATEGORY]: 'cDeposit', 'เติมเงินทอน': 'cChange', 'อื่นๆ': 'cOther' }
const METHOD_WORD: Record<string, PosWord> = { cash: 'cash', transfer: 'transferShort', qr: 'qr', card: 'mCard', split: 'mSplitOld' }

export function NewCashDrawer({ shopId, held, onClose }: { shopId: string | null; held: HeldForClose; onClose: () => void }) {
  const { lang } = useLang()
  const d = useCashDrawer(shopId)
  const { st, view, amount, pin, mgrPin, reason, setReason, kind, field, busy, err, summary, printMsg, session, carried, differs, result, sales, moves } = d
  const w = (key: PosWord, vars?: Record<string, string | number>) => t(key, lang, vars)
  const categoryLabel = (c: string) => Object.hasOwn(CATEGORY_WORD, c) ? w(CATEGORY_WORD[c]) : c

  const box = (f: Field, label: string, value: string, masked = false) => (
    <div>
      <div className={css.sec}>{label}</div>
      <button className={`${css.entry_box} ${field === f ? css.entry_on : ''}`} aria-label={label} aria-pressed={field === f} onClick={() => d.setField(f)}>
        {value ? (masked ? '•'.repeat(value.length) : fmt(Number(value))) : <span className={css.sec}>{masked ? 'PIN' : '0'}</span>}
      </button>
    </div>
  )
  const numpad = (
    <div className={css.keys}>
      {DRAWER_KEYS.map(k => <button key={k} onClick={() => d.press(k)}>{k === '⌫' ? w('del') : k}</button>)}
    </div>
  )
  // the box being typed in stays next to the keys; on a wide screen the rest is beside them
  const entry = (rest: ReactNode, typed: ReactNode, keysFirst = false) => (
    <div className={`${css.typing} ${keysFirst ? css.keysFirst : ''}`}>
      <div className={css.typingCol}>{rest}</div>
      <div className={css.typingCol}>{typed}{numpad}</div>
    </div>
  )
  // on the PIN step: the amount as it will be saved
  const entered = (label: string) => card(<>
    {note(label)}
    <div className={css.row}><b className={`${css.grow} ${css.entered}`}>{fmt(Number(amount))}</b><button className={css.btn} onClick={d.editAmount} disabled={busy}>{w('editAmount')}</button></div>
  </>)
  const save = (label: string, onClick: () => void) => primary(d.amountStep ? w('nextPin') : `${label} ${fmt(Number(amount))}`, onClick)
  const text = (label: string, value: string, set: (v: string) => void, placeholder = '') => (
    <label className={css.label}>{label}<input className={css.field} value={value} maxLength={200} placeholder={placeholder} onChange={e => set(e.target.value)} /></label>
  )
  const primary = (label: string, onClick: () => void) => <button className={`${css.btnMain} ${css.big}`} onClick={onClick} disabled={busy}>{busy ? w('saving') : label}</button>
  const plain = (label: string, onClick: () => void) => <button className={css.btn} onClick={onClick} disabled={busy}>{label}</button>
  const line = (l: string, r: string, cls = '') => <div className={`${css.total} ${cls}`}><span>{l}</span><span>{r}</span></div>
  const card = (children: ReactNode) => <div className={css.card}>{children}</div>
  const note = (value: string) => <div className={css.sec}>{value}</div>
  const errBox = err && <div role="alert" className={css.alert}>{say(err, lang)}</div>
  const verdict = (difference: number) => line(w(difference < 0 ? 'shortWord' : difference > 0 ? 'overWord' : 'exactWord'), sign(difference), difference === 0 ? `${css.strong} ${css.ok}` : `${css.strong} ${css.bad}`)

  let title = w('drawerTitle')
  let body: ReactNode
  let foot: ReactNode = null

  if (summary) {
    title = w('closedTitle')
    body = (<>
      {card(<>
        {line(w('cashExpected'), fmt(summary.expected))}
        {line(w('countedAmt'), fmt(summary.counted))}
        {verdict(summary.difference)}
        {note(`${summary.no_checker ? w('noChecker') : w('checkerIs', { n: summary.checked_by ?? '-' })} · ${w('carriesOn')}`)}
      </>)}
      {printMsg && <div role="status" className={css.sec}>{say(printMsg, lang)}</div>}
    </>)
    foot = (<>
      {plain(w(printMsg && 'key' in printMsg && printMsg.key === 'autoPrintOff' ? 'printSummary' : 'printSummaryAgain'), () => void d.printSummary(summary))}
      {primary(w('finished'), onClose)}
    </>)
  } else if (d.loadErr) {
    body = <div role="alert" className={css.alert}>{say(d.loadErr, lang)}</div>
    foot = primary(w('retry'), () => void d.load())
  } else if (!st) {
    body = <div className={css.empty}>{w('loading')}</div>
  } else if (!session) {
    title = w('openTitle')
    const inDrawer = w(carried !== null ? 'inDrawerFix' : 'inDrawer')
    body = <>{d.openNote && <div role="status" className={css.note}>{say(d.openNote, lang)}</div>}{d.amountStep ? entry(<>
      {card(carried !== null ? (<>
        {note(w('carriedFromLast'))}
        <b>{fmt(carried)}</b>
        {st.carried_from && note(w('countedBy', { n: st.carried_from.counted_by ?? '-', t: dateTime(st.carried_from.counted_at) }))}
        {!!st.cash_since_count && note(w('cashSinceCount', { a: sign(st.cash_since_count) }))}
      </>) : note(w('firstShift')))}
      {differs && (<>
        <div className={css.bad}>{w('differsBy', { n: sign(Number(amount) - Math.round(carried ?? 0)) })}</div>
        {text(w('reason'), reason, setReason, w('egBank'))}
      </>)}
    </>, box('amount', inDrawer, amount)) : entry(entered(w('inDrawer')), box('pin', w('yourPin'), pin, true))}</>
    foot = <>{errBox}{save(w('startShift'), () => void d.openDrawer())}</>
  } else if (view === 'move') {
    title = w(kind === 'paid_out' ? 'payOutTitle' : 'payInTitle')
    const cats = kind === 'paid_out' ? OUT_CATEGORIES : IN_CATEGORIES
    body = d.amountStep ? entry(<>
      <div className={css.segment}>
        {(['paid_out', 'paid_in'] as const).map(k => (
          <button key={k} aria-pressed={kind === k} className={kind === k ? css.on : ''} onClick={() => { d.setKind(k); d.setCategory('') }}>{w(k === 'paid_out' ? 'payOut' : 'payIn')}</button>
        ))}
      </div>
      <div>
        <div className={css.sec}>{w(kind === 'paid_out' ? 'whatFor' : 'whyIn')}</div>
        <div className={css.options}>
          {cats.map(c => <button key={c} aria-pressed={d.category === c} className={d.category === c ? css.on : ''} onClick={() => d.setCategory(c)}>{categoryLabel(c)}</button>)}
        </div>
      </div>
      {text(w(d.category === 'อื่นๆ' ? 'detailNeeded' : 'note'), d.note, d.setNote, d.category === 'อื่นๆ' ? '' : w('detailEg'))}
    </>, box('amount', w('amount'), amount), true) : entry(<>
      {entered(`${categoryLabel(d.category)}${d.note.trim() ? ` · ${d.note.trim()}` : ''}`)}
      {note(w('moveWarn'))}
    </>, d.pinField === 'mgr' ? box('mgr', w('managerPin'), mgrPin, true) : box('pin', w(kind === 'paid_out' ? 'payerPin' : 'adderPin'), pin, true))
    foot = <>{errBox}{save(w(kind === 'paid_out' ? 'savePayOut' : 'savePayIn'), () => void d.saveMovement())}{plain(w('goBack'), () => d.resetInputs('main'))}</>
  } else if (view === 'cancel') {
    const m = moves.find(x => x.id === d.cancelId)
    title = w('cancelEntry')
    body = entry(<>
      {m && card(line(`${time(m.at)} ${categoryLabel(m.category)}${m.note ? ' · ' + m.note : ''}`, `${m.kind === 'paid_out' ? '−' : '+'}${fmt(m.amount)}`))}
      {text(w('cancelReason'), reason, setReason)}
    </>, box('mgr', w('managerPin'), mgrPin, true))
    foot = <>{errBox}{primary(w('cancelThis'), () => void d.cancelMovement())}{plain(w('goBack'), () => d.resetInputs('main'))}</>
  } else if (view === 'count') {
    title = w('countTitle')
    body = entry(<>
      <HeldAtClose key="count" {...held} busy={busy} />
      {d.amountStep ? <div>{w('countAll')}</div> : entered(w('countedTotal'))}
      {d.amountStep ? card(<>{note(w('cashExpected'))}{note(w('hiddenUntil'))}</>) : note(w('countWarn'))}
    </>, d.amountStep ? box('amount', w('countedTotal'), amount) : box('pin', w('counterPin'), pin, true))
    foot = <>{errBox}{save(w('confirmCount'), () => void d.countCash())}{plain(w('goBack'), () => d.resetInputs('main'))}</>
  } else if (view === 'recount') {
    title = w('recountTitle')
    body = entry(<>
      <div>{w('recountHint')}</div>
      {!d.amountStep && entered(w('newCount'))}
    </>, d.amountStep ? box('amount', w('newCount'), amount) : box('mgr', w('managerPin'), mgrPin, true))
    foot = <>{errBox}{save(w('saveRecount'), () => void d.recount())}{plain(w('goBack'), () => d.resetInputs('main', 'mgr'))}</>
  } else if (session.status === 'counted' && result) {
    title = w('confirmTitle')
    const before = cashBeforeOpen(session.opening_cash, result)
    const { costs, costTotal, deposits, deposited } = splitPaidOut(result.paid_out, moves)
    body = entry(<>
      <HeldAtClose key="confirm" {...held} busy={busy} />
      {card(<>
        {line(w('openingCash'), fmt(session.opening_cash))}
        {!!before && line(w('cashBeforeOpen'), sign(-before))}
        {line(w('cashSales'), `${result.cash_sales < 0 ? '−' : '+'}${fmt(Math.abs(result.cash_sales))}`)}
        {(sales?.refund_bills ?? 0) > 0 && note(w('refundNote', { n: sales?.refund_bills ?? 0, a: fmt(sales?.refund_cash) }))}
        {(sales?.test_bills ?? 0) > 0 && <div className={css.warn}>{w('testNote', { n: sales?.test_bills ?? 0, a: fmt(sales?.test_total) })}</div>}
        {costTotal > 0 && line(`− ${w('paidOutN', { n: costs.length })}`, fmt(costTotal))}
        {deposits.length > 0 && line(`− ${w('cDeposit')}`, fmt(deposited))}
        {result.paid_in > 0 && line(`+ ${w('paidInN', { n: moves.filter(m => m.kind === 'paid_in').length })}`, fmt(result.paid_in))}
        {line(w('cashExpected'), fmt(result.expected), css.strong)}
        {line(w('countedAmt'), fmt(result.counted), css.strong)}
        {verdict(result.difference)}
        {note(`${w('counterLine', { n: session.counted_by ?? '-', t: time(session.counted_at) })}${result.recounts > 0 ? ` · ${w('recountedN', { n: result.recounts })}` : ''}`)}
      </>)}
      {result.difference !== 0 && text(w('diffReasonAsk'), reason, setReason, w('egChange'))}
      {note(w('pinLockNote'))}
      {plain(w('closeAlone'), () => void d.closeDrawer(true))}
      {plain(w('managerRecount'), () => d.resetInputs('recount'))}
      {note(w('aloneNote'))}
    </>, <>
      {!d.counterPin.current && box('pin', w('closerPin'), pin, true)}
      {box('mgr', w('mgrCheck'), mgrPin, true)}
    </>)
    foot = <>{errBox}{primary(w(isAutoPrintOn() ? 'closeAndPrint' : 'closeConfirm'), () => void d.closeDrawer(false))}</>
  } else {
    const bm = sales?.by_method ?? {}
    title = w('shiftOpen')
    const bills = (label: string, n: number) => w('nBills', { m: label, n })
    body = (<>
      {note(w('openedBy', { n: session.opened_by ?? '-', t: dateTime(session.opened_at), a: fmt(session.opening_cash) }))}
      {card(<>
        <div className={css.strong}>{w('shiftSales')}</div>
        {line(bills(w('cash'), bm.cash?.bills ?? 0), w('afterCount'))}
        {(['transfer', 'qr', 'card', 'split'] as const).filter(k => bm[k]).map(k => (
          <div key={k}>{line(bills(w(METHOD_WORD[k]), bm[k].bills), k === 'split' ? '' : fmt(bm[k].amount))}</div>
        ))}
        {line(bills(w('totalSales'), sales?.bills ?? 0), w('afterCount'))}
        {(sales?.void_bills ?? 0) > 0 && line(bills(w('voidedBills'), sales?.void_bills ?? 0), '')}
        {(sales?.refund_bills ?? 0) > 0 && line(bills(w('refundedBills'), sales?.refund_bills ?? 0), '')}
        {(sales?.test_bills ?? 0) > 0 && line(bills(w('testBills'), sales?.test_bills ?? 0), fmt(sales?.test_total))}
        {note(w('salesNote'))}
      </>)}
      {card(<>
        <div className={css.strong}>{w('movesTitle')}</div>
        {moves.length === 0 && note(w('noneYet'))}
        {moves.map(m => (
          <div key={m.id} className={css.row}>
            <span className={css.sec}>{time(m.at)}</span>
            <span className={`${css.grow} ${css.wrap}`}>{categoryLabel(m.category)}{m.note ? ` · ${m.note}` : ''}{m.by ? ` (${m.by})` : ''}</span>
            <span>{m.kind === 'paid_out' ? '−' : '+'}{fmt(m.amount)}</span>
            <button className={css.btnQuiet} onClick={() => { d.resetInputs('cancel', 'mgr'); d.setCancelId(m.id ?? null) }}>{w('cancel')}</button>
          </div>
        ))}
      </>)}
      <div className={css.two}>
        {plain(w('payOut'), () => { d.resetInputs('move'); d.setKind('paid_out') })}
        {plain(w('payIn'), () => { d.resetInputs('move'); d.setKind('paid_in') })}
      </div>
    </>)
    foot = <>{errBox}{primary(w('countAndClose'), () => d.resetInputs('count'))}</>
  }

  // a tap outside or Esc must not close the window while it is saving
  return <Dialog ownKeys wide title={title} onClose={() => { if (!busy) onClose() }} foot={foot}>{body}</Dialog>
}
