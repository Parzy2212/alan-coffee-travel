'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { getMenuName } from '@/lib/menu-i18n'
import { formatSecondary } from '@/lib/currency'
import { TIER_META } from '@/lib/loyalty'
import type { PosCustomer } from '@/lib/customers'
import { MoneyInput } from '@/components/MoneyInput'
import { DISCOUNT_PRESETS, lineUnitPrice } from '@/components/pos/terminal/helpers'
import type { CartItem, DiscountKey } from '@/components/pos/terminal/types'
import { explained, EXPLAIN_UI } from '@/components/pos/look/ExplainMode'
import { HELP_UI } from '@/lib/help-text'
import { Icon } from '@/components/pos/look/icons'
import { DISCOUNT_WORD, kip, noteText, num } from '@/components/pos/look/words'
import { useDialog } from '@/components/pos/look/use-dialog'
import css from '@/app/pos/look.module.css'

export type BillPanelProps = {
  cart: CartItem[]
  totalItems: number
  subtotal: number
  discountAmt: number
  // the discount was made bigger so the total ends on a round number
  discountRounded: boolean
  discountRoundStep: number
  discountCapLak: number
  finalTotal: number
  canClear: boolean
  confirmClear: boolean
  setConfirmClear: (on: boolean) => void
  onClear: () => void
  onDecrement: (cartKey: string) => void
  onIncrement: (cartKey: string) => void
  onEdit: (cartKey: string) => void
  onDelete: (cartKey: string) => void
  // the line that was just taken off and can still be put back
  takenOff: CartItem | null
  onPutBack: () => void
  selectedCustomer: PosCustomer | null
  onPickCustomer: () => void
  onRemoveCustomer: () => void
  discountPreset: DiscountKey | ''
  setDiscountPreset: (key: DiscountKey | '') => void
  discountOtherAmt: string
  setDiscountOtherAmt: (v: string) => void
  discountOtherReason: string
  setDiscountOtherReason: (v: string) => void
  onHold: () => void
  onCharge: () => void
  explaining: boolean
  onExplain: () => void
}

export function BillPanel(p: BillPanelProps) {
  const { lang } = useLang()
  // phones only: the bill covers the menu when opened from the bottom bar
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const linesRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const closeBill = useCallback(() => setOpen(false), [])
  useDialog(ref, open, closeBill)
  // a line that was added or changed may be below the edge of a short list
  const shownQty = useRef<Map<string, number> | null>(null)
  useEffect(() => {
    const was = shownQty.current
    shownQty.current = new Map(p.cart.map(i => [i.cartKey, i.qty]))
    const at = was ? p.cart.findLastIndex(i => i.qty > (was.get(i.cartKey) ?? 0)) : -1
    if (at >= 0) linesRef.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [p.cart])
  // a tablet turned while the bill is open shows bill and menu together: no window any more, so Tab must get out
  useEffect(() => {
    if (!open) return
    const check = () => { if (!backRef.current?.checkVisibility()) setOpen(false) }
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [open])
  const [showDiscount, setShowDiscount] = useState(false)
  const discountRef = useRef<HTMLDivElement>(null)
  // on a small tablet they open below the edge of the part that scrolls
  useEffect(() => { discountRef.current?.scrollIntoView({ block: 'nearest' }) }, [showDiscount, p.discountPreset])
  const empty = p.cart.length === 0
  const secondary = empty ? '' : formatSecondary(p.finalTotal)
  // leaving the bill also closes what was opened on it, so the next bill starts clean
  const leave = (next: () => void) => () => { setOpen(false); setShowDiscount(false); next() }
  const items = t('nItems', lang, { n: p.totalItems })

  return (
    <>
      <aside ref={ref} tabIndex={-1} role={open ? 'dialog' : undefined} aria-modal={open || undefined} className={`${css.bill} ${open ? css.billOpen : ''}`} aria-label={t('thisBill', lang)}>
        <div className={css.billHead} {...(p.canClear ? explained('clearBill') : {})}>
          <button ref={backRef} className={`${css.icon} ${css.phoneOnly}`} style={{ alignItems: 'center', justifyContent: 'center' }} onClick={() => setOpen(false)} aria-label={t('back', lang)}><Icon name="back" /></button>
          <span className={css.billTitle}>{p.confirmClear && p.canClear ? t('clearAsk', lang) : <>{t('thisBill', lang)} {!empty && items}</>}</span>
          {/* phones: the open bill covers the switch in the top bar */}
          <button {...EXPLAIN_UI} className={`${css.icon} ${css.phoneOnly} ${css.billExplain}`} onClick={p.onExplain} aria-pressed={p.explaining} aria-label={HELP_UI[lang].button}>?</button>
          {p.canClear && (p.confirmClear ? (<>
            <button className={css.btnBad} style={{ minHeight: 44 }} onClick={p.onClear}>{t('confirm', lang)}</button>
            <button className={css.btnQuiet} style={{ minHeight: 44 }} onClick={() => p.setConfirmClear(false)}>{t('cancel', lang)}</button>
          </>) : <button className={css.btnQuiet} style={{ minHeight: 44 }} onClick={() => p.setConfirmClear(true)}>{t('clearBill', lang)}</button>)}
        </div>

        <div ref={linesRef} className={css.lines}>
          {empty
            ? <div className={css.empty}><div className={css.strong}>{t('emptyBill', lang)}</div>{t('emptyBillHint', lang)}</div>
            : p.cart.map(item => (
              <div key={item.cartKey} className={css.line}>
                <div className={css.row}>
                  <span className={css.lineName}>{getMenuName(item.recipe, lang)}</span>
                  <span className={css.linePrice}>{num(lineUnitPrice(item) * item.qty)}</span>
                </div>
                {item.customization && <div className={`${css.sec} ${css.wrap}`}>{noteText(item.customization, lang)}</div>}
                <div className={css.row} style={{ marginTop: 8, gap: 0 }}>
                  <div className={css.stepper} {...explained('lineQty')}>
                    <button className={css.icon} onClick={() => p.onDecrement(item.cartKey)} aria-label={t('less', lang)}><Icon name="minus" /></button>
                    <b>{item.qty}</b>
                    <button className={css.icon} onClick={() => p.onIncrement(item.cartKey)} aria-label={t('add', lang)}><Icon name="plus" /></button>
                  </div>
                  <span className={css.grow} />
                  <button {...explained('lineEdit')} className={css.icon} onClick={() => p.onEdit(item.cartKey)} aria-label={t('edit', lang)}><Icon name="edit" /></button>
                  <button {...explained('lineRemove')} className={css.icon} onClick={() => p.onDelete(item.cartKey)} aria-label={t('remove', lang)}><Icon name="trash" /></button>
                </div>
              </div>
            ))}
        </div>

        {p.takenOff && (
          <div role="status" className={css.takenOff} {...explained('linePutBack')}>
            <span className={`${css.grow} ${css.wrap}`}>{t('tookOff', lang)} {getMenuName(p.takenOff.recipe, lang)} × {p.takenOff.qty}</span>
            <button className={css.btn} onClick={p.onPutBack}>{t('putBack', lang)}</button>
          </div>
        )}
        <div className={css.billFoot}>
          <div className={css.billExtra}>
          {p.selectedCustomer && (
            <div className={css.customer} {...explained('customer')}>
              <button onClick={p.onPickCustomer}>
                <span className={css.strong}>{p.selectedCustomer.name ?? '—'}</span>
                <span className={css.sec}>
                  {p.selectedCustomer.vip_tier !== 'regular' && ` · ${TIER_META[p.selectedCustomer.vip_tier].label}`} · {num(p.selectedCustomer.loyalty_points)} {t('points', lang)}
                  {p.selectedCustomer.is_birthday_today && ` · ${t('birthday', lang)}`}
                </span>
              </button>
              <button className={css.icon} onClick={p.onRemoveCustomer} aria-label={t('removeCustomer', lang)}><Icon name="close" /></button>
            </div>
          )}
          <div className={css.two}>
            <button {...explained('customer')} className={css.btn} onClick={p.onPickCustomer}><Icon name="user" />{t('customer', lang)}</button>
            <button {...explained('discount')} className={css.btn} disabled={empty} aria-expanded={showDiscount} onClick={() => setShowDiscount(v => !v)}>{t('discount', lang)}</button>
          </div>
          {showDiscount && !empty && (
            <div ref={discountRef} className={css.two} {...explained('discount')}>
              {DISCOUNT_PRESETS.map(d => {
                const on = p.discountPreset === d.key
                return (
                  <button key={d.key} aria-pressed={on} className={`${css.btn} ${on ? css.on : ''}`} onClick={() => { p.setDiscountPreset(on ? '' : d.key); setShowDiscount(false) }}>
                    {t(DISCOUNT_WORD[d.key], lang)}{d.pct > 0 && ` ${d.pct}%`}
                  </button>
                )
              })}
            </div>
          )}
          {!empty && p.discountPreset === 'other' && (
            <div ref={showDiscount ? undefined : discountRef} className={css.two} {...explained('discount')}>
              {/* MoneyInput takes a style, not a class */}
              <MoneyInput value={p.discountOtherAmt} onChange={p.setDiscountOtherAmt} placeholder={t('amount', lang)} ariaLabel={t('amount', lang)}
                style={{ width: '100%', height: 48, padding: '0 14px', border: '1px solid var(--ctl)', borderRadius: 10, backgroundColor: 'var(--card)' }} />
              <input className={css.field} value={p.discountOtherReason} onChange={e => p.setDiscountOtherReason(e.target.value)} placeholder={t('reason', lang)} aria-label={t('reason', lang)} />
            </div>
          )}
          {p.discountAmt > 0 && (
            <div className={css.sec}>
              <div className={css.total}><span>{t('beforeDiscount', lang)}</span><span>{num(p.subtotal)}</span></div>
              <div className={css.total}>
                <span>{t('discount', lang)}{p.discountPreset && ` · ${t(DISCOUNT_WORD[p.discountPreset], lang)}`}{p.discountRounded && ` · ${t('roundedTo', lang, { n: num(p.discountRoundStep) })}`}</span>
                <span>−{num(p.discountAmt)}</span>
              </div>
              {p.discountAmt > p.discountCapLak && <div className={css.bad}>{t('overCap', lang, { n: num(p.discountCapLak) })}</div>}
            </div>
          )}
          </div>
          <div className={css.total}><span>{t('sum', lang)}</span><b>{kip(p.finalTotal, lang)}</b></div>
          {secondary && <div className={css.sec} style={{ textAlign: 'right' }}>≈ {secondary}</div>}
          <div className={css.payRow}>
            <button {...explained('holdBill')} className={css.btn} disabled={empty} onClick={leave(p.onHold)}>{t('holdBill', lang)}</button>
            <button {...explained('takeMoney')} className={`${css.btnMain} ${css.big}`} disabled={empty} onClick={leave(p.onCharge)}>{t('takeMoney', lang)}</button>
          </div>
        </div>
      </aside>

      <div className={css.bar}>
        <button {...explained('viewBill')} onClick={() => setOpen(true)}>{t('viewBill', lang)}{!empty && ` · ${p.totalItems}`}</button>
        <button {...explained('takeMoney')} disabled={empty} onClick={leave(p.onCharge)}>{empty ? t('emptyBill', lang) : `${t('takeMoney', lang)} ${kip(p.finalTotal, lang)}`}</button>
      </div>
    </>
  )
}
