'use client'

import { useLang } from '@/contexts/LanguageContext'
import { say, t, type PosWord } from '@/lib/pos-i18n'
import { canRemove, canSellAgain, isOldFormat, reasonOf, reasonWordOf, useStuckBills, type StuckArgs, type StuckSummary } from '@/components/pos/terminal/useStuckBills'
import { Dialog } from '@/components/pos/look/Dialog'
import { num } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

const PAY_WORD: Record<string, PosWord> = { cash: 'cash', qr: 'qr', transfer: 'transferShort', split: 'split' }
const LOCALE = { th: 'th-TH', lo: 'lo-LA', en: 'en-GB' }

export function NewStuckBills({ shopId }: { shopId: string | null }) {
  const { lang } = useLang()
  const s = useStuckBills(shopId)
  const w = (key: PosWord, vars?: Record<string, string | number>) => t(key, lang, vars)
  if (s.stuck.length === 0) return null
  return (
    <>
      <button className={`${css.alert} ${css.wide}`} onClick={s.openList}>{w('stuckStrip', { n: s.stuck.length })}</button>
      {s.open && (
        <Dialog ownKeys title={w('stuckTitle', { n: s.stuck.length })} onClose={s.closeList}>
          <div className={css.card}>
            {w('stuckIntro')}
            <ol style={{ listStyle: 'decimal', paddingLeft: 20 }}>
              {(['stuck1', 'stuck2'] as const).map(k => <li key={k}>{w(k)}</li>)}
            </ol>
          </div>
          {s.note && <div role="alert" className={css.alert}>{say(s.note, lang)}</div>}
          {s.stuck.map(o => {
            const args = ((o.payload.args ?? o.payload) as StuckArgs) || {}
            const sum = (o.payload.summary ?? {}) as StuckSummary
            const oldFormat = isOldFormat(o), reason = reasonOf(o)
            const extra = [
              args.p_table_number && w('tableN', { n: args.p_table_number }),
              args.p_customer_name && w('customerN', { n: args.p_customer_name }),
              args.p_discount_lak ? `${w('discount')} ${num(args.p_discount_lak)}${args.p_discount_reason ? ` (${args.p_discount_reason})` : ''}` : '',
              args.p_staff_note && w('noteN', { n: args.p_staff_note }),
            ].filter(Boolean).join(' · ')
            const when = new Date(args.p_created_at ?? o.createdAt).toLocaleString(LOCALE[lang], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
            const pay = args.p_payment_method ?? ''
            return (
              <div key={o.id} className={css.card}>
                <div className={`${css.total} ${css.strong}`}>
                  <span>{args.p_queue_number ? `${w('queueN', { n: args.p_queue_number })} · ` : ''}{when}{args.p_is_test || oldFormat ? ' · TEST' : ''}</span>
                  <span>{typeof args.p_expected_total === 'number' ? num(args.p_expected_total) : ''} {Object.hasOwn(PAY_WORD, pay) ? w(PAY_WORD[pay]) : ''}</span>
                </div>
                <div className={css.sec}>
                  {sum.items?.length
                    ? sum.items.map((i, n) => <div key={n}>{i.qty} x {i.name || w('noItemName')} @ {num(i.price)}{i.note ? ` (${i.note})` : ''}</div>)
                    : <div>{w(oldFormat ? 'itemsOld' : 'itemsUnknown', { n: args.p_cart?.length ?? 0 })}</div>}
                  {extra && <div>{extra}</div>}
                  {typeof sum.received === 'number' && <div>{w('receivedN', { n: num(sum.received) })}</div>}
                </div>
                <div className={`${css.bad} ${css.wrap}`}>{w('causeIs')} {w(reasonWordOf(o))} {reason && <span className={css.sec}>({reason})</span>}</div>
                {canSellAgain(o) ? !oldFormat && (
                  <ol start={3} style={{ listStyle: 'decimal', paddingLeft: 20 }}><li>{w('stuck3')}</li><li>{w('stuck4')}</li></ol>
                ) : !oldFormat && <div className={`${css.strong} ${css.wrap}`}>{w('stuckWait')}</div>}
                {s.removing === o.id && canRemove(o) ? (<>
                  <form onSubmit={e => { e.preventDefault(); void s.confirmRemove(o.id) }}>
                  <input className={css.field} type="password" inputMode="numeric" maxLength={4} autoFocus value={s.pin} aria-label={w('managerPin')} placeholder={w('managerPin')}
                    onChange={e => s.setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
                  </form>
                  <div className={css.two}>
                    <button className={css.btnBad} onClick={() => void s.confirmRemove(o.id)} disabled={s.busy}>{w(s.busy ? 'checkingNow' : 'removeStuck')}</button>
                    <button className={css.btn} onClick={s.keep}>{w('cancel')}</button>
                  </div>
                </>) : (
                  <div className={css.two}>
                    <button className={css.btnMain} onClick={() => void s.sendAgain(o.id)}>{w('sendAgain')}</button>
                    {canRemove(o) && <button className={css.btn} onClick={() => s.askRemove(o.id)}>{w(oldFormat ? 'removeStuck' : 'soldAgain')}</button>}
                  </div>
                )}
              </div>
            )
          })}
        </Dialog>
      )}
    </>
  )
}
