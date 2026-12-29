'use client'

import { useRef, useState, type ComponentProps } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { fmtQueue, fmtTime } from '@/components/pos/terminal/helpers'
import type { OrdersDrawer } from '@/components/pos/terminal/OrdersDrawer'
import type { PaymentMethod, QueueEntry, QueueAction, TodayOrder } from '@/components/pos/terminal/types'
import { useReprint, useVoid } from '@/components/pos/terminal/useOrderActions'
import { Dialog } from '@/components/pos/look/Dialog'
import { useDialog } from '@/components/pos/look/use-dialog'
import { Icon } from '@/components/pos/look/icons'
import { WaitingBills } from '@/components/pos/look/WaitingBills'
import { kip, noteText, PAY_WORD } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

export function NewOrdersDrawer(p: ComponentProps<typeof OrdersDrawer>) {
  const { lang } = useLang()
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, p.open)
  // hidden, not removed: a print error that comes after closing must still be there on reopening
  return (
    <div hidden={!p.open}>
      <div className={css.drawerShade} onClick={p.onClose} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('queueShort', lang)} className={css.drawer}>
        <div className={css.dialogHead}>
          <span className={`${css.dialogTitle} ${css.grow}`}>{t('queueShort', lang)}</span>
          <button className={css.icon} onClick={p.onClose} aria-label={t('close', lang)}><Icon name="close" /></button>
        </div>
        {[p.queueError, ...p.loadErrors].map(msg => msg && <div key={msg} role="alert" className={css.alert} style={{ margin: 12 }}>{msg}</div>)}
        {p.open && <WaitingBills />}
        <div className={css.part}><span>{t('queueNow', lang)}</span><span>{p.queueEntries.length || ''}</span></div>
        <div className={css.queue}>
          {p.queueEntries.length === 0 && <div className={css.empty}>{t('noQueue', lang)}</div>}
          {p.queueEntries.map(e => <QueueRow key={e.order_id} entry={e} onUpdate={p.onUpdateQueue} />)}
        </div>
        <div className={css.part}><span>{t('todayOrders', lang)}</span>{p.todayCount > 0 && <span>{t('nItems', lang, { n: p.todayCount })} · {kip(p.todayTotal, lang)}</span>}</div>
        <div className={css.lines}>
          {p.todayOrders.length === 0 && <div className={css.empty}>{t('noOrders', lang)}</div>}
          {p.todayOrders.map(o => <OrderRow key={o.id} order={o} shopId={p.shopId} onVoided={p.onVoided} onReprint={p.onReprint} />)}
        </div>
      </div>
    </div>
  )
}

function QueueRow({ entry, onUpdate }: { entry: QueueEntry; onUpdate: (orderId: string, status: QueueAction) => void }) {
  const { lang } = useLang()
  const making = entry.queue_status === 'making', ready = entry.queue_status === 'ready'
  return (
    <div className={css.entry}>
      <div className={css.row}>
        <span className={css.number}>{fmtQueue(entry.queue_number)}</span>
        <span className={`${css.grow} ${ready ? css.ok : css.sec}`}>{t(ready ? 'ready' : making ? 'making' : 'waiting', lang)}</span>
        {ready
          ? <button className={css.btnMain} onClick={() => onUpdate(entry.order_id, 'collected')}>{t('collected', lang)}</button>
          : (<>
            {!making && <button className={css.btn} onClick={() => onUpdate(entry.order_id, 'making')}>{t('startMaking', lang)}</button>}
            <button className={css.btnMain} onClick={() => onUpdate(entry.order_id, 'ready')}>{t('markReady', lang)}</button>
          </>)}
      </div>
      <div className={`${css.sec} ${css.wrap}`}>{entry.summary || '—'}</div>
      {entry.staff_note && <div className={`${css.strong} ${css.wrap}`}>{t('noteN', lang, { n: entry.staff_note })}</div>}
    </div>
  )
}

function OrderRow({ order, shopId, onVoided, onReprint }: {
  order: TodayOrder; shopId: string | null; onVoided: () => void; onReprint: (order: TodayOrder) => Promise<void>
}) {
  const { lang } = useLang()
  const [printErr, setPrintErr] = useState('')
  const v = useVoid(order, shopId, onVoided)
  const { state, go } = useReprint(order, onReprint, setPrintErr, lang)
  const isVoid = order.status === 'void'
  const no = fmtQueue(order.queue_number)
  const payWord = PAY_WORD[order.payment_method as PaymentMethod]
  return (
    <div className={css.entry}>
      <div className={css.row}>
        <span className={css.number}>{no}</span>
        <span className={css.sec}>{fmtTime(order.created_at_vt)}</span>
        {order.status === 'test' && <span className={css.tag}>{t('testBill', lang)}</span>}
        <span className={css.grow} />
        <span className={css.strong}>{kip(order.total_lak, lang)}</span>
        <span className={css.sec}>{payWord ? t(payWord, lang) : '—'}</span>
      </div>
      <div className={`${css.sec} ${css.wrap}`}>{order.items.map(i => `${i.qty}× ${i.name}${i.note ? ` (${noteText(i.note, lang)})` : ''}`).join(', ')}</div>
      {order.staff_note && <div className={css.wrap}>{t('noteN', lang, { n: order.staff_note })}</div>}
      {isVoid
        ? <div className={css.bad}>{t('voided', lang)}{order.void_reason && ` · ${order.void_reason}`}</div>
        : (
          <div className={css.row} style={{ justifyContent: 'flex-end', marginTop: 4 }}>
            <button className={css.btnQuiet} onClick={go} disabled={state === 'printing'} aria-label={t('reprint', lang, { n: no })}>
              <Icon name={state === 'sent' ? 'check' : 'print'} />{t('reprintShort', lang)}
            </button>
            <button className={`${css.btnQuiet} ${css.bad}`} onClick={() => v.setOpen(true)}>{t('voidBill', lang)}</button>
          </div>
        )}
      {!isVoid && printErr && <div role="alert" className={css.alert}>{t('printFailed', lang)}: {printErr}</div>}
      {v.open && (
        <Dialog narrow ownKeys zIndex={300} title={`${t('voidBill', lang)} ${no}`} sub={kip(order.total_lak, lang)} onClose={v.close}>
          <form onSubmit={e => { e.preventDefault(); void v.doVoid() }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input className={css.field} value={v.reason} onChange={e => v.setReason(e.target.value)} placeholder={t('reasonNeeded', lang)} aria-label={t('reasonNeeded', lang)} maxLength={200} data-autofocus disabled={v.loading} />
            <input className={css.field} value={v.pin} onChange={e => v.setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder={t('managerPin', lang)} aria-label={t('managerPin', lang)}
              type="password" inputMode="numeric" autoComplete="off" disabled={v.loading} />
            {v.errMsg && <div role="alert" className={css.alert}>{v.errMsg}</div>}
            <button type="submit" className={css.btnBad} disabled={v.loading}>{t(v.loading ? 'saving' : 'voidBill', lang)}</button>
            <button type="button" className={css.btn} onClick={v.close} disabled={v.loading}>{t('keepBill', lang)}</button>
          </form>
        </Dialog>
      )}
    </div>
  )
}
