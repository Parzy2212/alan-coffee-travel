'use client'

import { QrImage } from '@/components/QrImage'
import { qrFits } from '@/lib/qr'
import { useContext, useRef } from 'react'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { TIER_META } from '@/lib/loyalty'
import { PAY_METHODS } from '@/components/pos/terminal/helpers'
import { useCharge, QUICK_AMTS, type ChargeProps } from '@/components/pos/terminal/useCharge'
import { Icon } from '@/components/pos/look/icons'
import { kip, num, PAY_WORD } from '@/components/pos/look/words'
import { useDialog } from '@/components/pos/look/use-dialog'
import { ExplainSwitch, explained, EXPLAIN_UI } from '@/components/pos/look/ExplainMode'
import { HELP_UI } from '@/lib/help-text'
import css from '@/app/pos/look.module.css'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'] as const
const RECEIPT_LANGS: { code: Lang; label: string }[] = [{ code: 'th', label: 'ไทย' }, { code: 'lo', label: 'ລາວ' }, { code: 'en', label: 'EN' }]

// smaller figures for amounts that would break in the middle of the number
const fit = (n: number) => Math.abs(n) >= 1e9 ? css.digits10 : Math.abs(n) >= 1e7 ? css.digits8 : ''

export function NewChargePopup(props: ChargeProps) {
  const { subtotal, discountCapLak, vipPct, selectedCustomer, onClose } = props
  const { lang } = useLang()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialog(dialogRef)
  const explain = useContext(ExplainSwitch)
  const c = useCharge(props)
  const { method, finalTotal, changeAmt, loading } = c
  const sentDiscount = Math.min(c.discountAmt, subtotal)
  const { byBank, xferIn } = c
  const entered = method === 'cash' ? c.received !== '' : method === 'split' && (c.splitCash !== '' || c.splitTransfer !== '')
  const exact = c.exact

  const confirmText = loading ? t('saving', lang)
    : method === 'cash' ? (!entered ? t('enterAmount', lang) : changeAmt < 0 ? t('notEnough', lang) : changeAmt > 0 ? t('gotCashChange', lang, { n: num(changeAmt) }) : t('gotCash', lang))
    : method === 'transfer' && !c.selectedBank && c.banksLoaded ? t('pickBank', lang)
    : method === 'split' ? (c.splitTotal < finalTotal ? t('notEnough', lang) : c.splitXferNum > finalTotal ? t('transferOver', lang) : changeAmt > 0 ? t('gotCashChange', lang, { n: num(changeAmt) }) : t('gotCash', lang))
    : t('moneyIn', lang)

  return (
    <div className={`${css.shade} ${css.fullPhone}`} onClick={e => { if (e.target === e.currentTarget && !loading) onClose() }}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('takeMoney', lang)} className={`${css.dialog} ${css.pay}`}>

        {/* what to take, what came in, what to give back */}
        <div className={css.payLeft} {...explained('paySummary')}>
          <div>
            <div>{t('toReceive', lang)}</div>
            <div className={`${css.money} ${fit(finalTotal)}`}>{num(finalTotal)}</div>
            {c.discountAmt > 0 && (
              <div className={css.payNote}>{t('beforeDiscount', lang)} {num(subtotal)} · {t('discount', lang)} {num(c.discountAmt)}</div>
            )}
          </div>
          {selectedCustomer && (
            <div className={`${css.payGap} ${css.payNote}`}>
              <div>{selectedCustomer.name ?? '—'}{selectedCustomer.vip_tier !== 'regular' && ` · ${TIER_META[selectedCustomer.vip_tier].label}`}</div>
              <div>{num(selectedCustomer.loyalty_points)} {t('points', lang)}</div>
              {vipPct > 0 && <div>{t('vipUsed', lang, { n: vipPct })}</div>}
              {selectedCustomer.is_birthday_today === true && <div>{t('birthday', lang)}</div>}
            </div>
          )}
          {method === 'cash' && entered && (
            <div className={css.payGap}>
              <div className={css.payNote}>{t('received', lang)}</div>
              <div className={`${css.money} ${fit(c.receivedNum)}`}>{num(c.receivedNum)}</div>
            </div>
          )}
          {method === 'split' && (
            <div className={`${css.payGap} ${css.payNote}`}>
              <div>{t('cash', lang)} {num(c.splitCashNum)}</div>
              <div>{t('transferShort', lang)} {num(c.splitXferNum)}</div>
            </div>
          )}
          {byBank && <div className={`${css.payGap} ${css.payNote}`}>{method === 'split' ? t('splitHint', lang, { n: kip(xferIn, lang) }) : t(method === 'qr' ? 'scanHint' : 'transferHint', lang)}</div>}
          {entered && (
            <div className={css.payEnd} aria-live="polite">
              <div>{t(changeAmt < 0 ? 'shortBy' : 'change', lang)}</div>
              <div className={`${css.change} ${fit(changeAmt)} ${changeAmt < 0 ? css.short : ''}`}>{num(Math.abs(changeAmt))}</div>
            </div>
          )}
        </div>

        <div className={css.payRight}>
          <div className={css.payTop}>
            <div className={css.segment} {...explained('payMethod')}>
              {PAY_METHODS.map(m => (
                <button key={m.value} disabled={!c.canPay[m.value]} aria-pressed={method === m.value} className={method === m.value ? css.on : ''}
                  onClick={() => { c.setMethod(m.value); c.clearErr() }}>{t(PAY_WORD[m.value], lang)}</button>
              ))}
            </div>
            <button {...EXPLAIN_UI} className={`${css.icon} ${css.billExplain} ${explain.on ? css.topOn : ''}`} onClick={explain.toggle} aria-pressed={explain.on} aria-label={HELP_UI[lang].button}>?</button>
            <button {...explained('payClose')} className={css.icon} onClick={onClose} disabled={loading} aria-label={t('close', lang)}><Icon name="close" /></button>
          </div>

          <div className={css.payBody}>
            {c.notSet && method !== 'qr' && method !== 'transfer' && (
              <div role="note" className={css.sec}>{t(c.notSet, lang)} <a className={css.link} href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer">{t('openSettings', lang)}</a></div>
            )}
            {method === 'cash' && (<>
              <div className={css.quick} {...explained('quickCash')}>
                <button className={c.received === exact ? css.picked : ''} onClick={() => c.pick(exact)}>{t('exact', lang)}<small aria-hidden="true">{num(Number(exact))}</small></button>
                {QUICK_AMTS.map(amt => (
                  <button key={amt} className={c.received === String(amt) ? css.picked : ''} onClick={() => c.pick(String(amt))}>{num(amt)}</button>
                ))}
              </div>
              <div className={css.keys} {...explained('cashKeys')}>
                {KEYS.map(key => (
                  <button key={key} onClick={() => c.pressKey(key)}>{key === '⌫' ? t('del', lang) : key}</button>
                ))}
              </div>
            </>)}

            {method === 'split' && (<>
              <div className={css.two} {...explained('paySplit')}>
                <label className={css.label}>{t('cash', lang)}
                  <input className={css.field} type="number" inputMode="numeric" placeholder="0" value={c.splitCash} onChange={e => c.setSplitCash(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className={css.label}>{t('transferShort', lang)}
                  <input className={css.field} type="number" inputMode="numeric" placeholder="0" value={c.splitTransfer} onChange={e => c.setSplitTransfer(e.target.value.replace(/\D/g, ''))} />
                </label>
              </div>
              <button {...explained('paySplit')} className={css.btn} onClick={() => { c.setSplitCash(String(Math.round(finalTotal / 2))); c.setSplitTransfer(String(Math.round(finalTotal / 2))) }}>{t('half', lang)}</button>
            </>)}

            {/* paid in two ways: what the shop has, for the part that is transferred */}
            {(method === 'qr' || (xferIn > 0 && (!c.banksLoaded || c.qrNumber !== ''))) && (
              <div className={css.qr} {...explained('payQr')}>
                {c.banksFailed ? <b role="alert">{t('qrNotLoaded', lang)}</b> : !c.banksLoaded ? t('loading', lang) : c.qrNumber ? (<>
                  {qrFits(c.qrNumber) ? <QrImage text={c.qrNumber} label="QR" style={{ width: 220 }} /> : <b role="alert">{t('qrTooLong', lang)}</b>}
                  {c.qrName && <b>{c.qrName}</b>}
                  <span style={{ overflowWrap: 'anywhere' }}>{c.qrNumber}</span>
                </>) : (<>
                  <b>{t('noQr', lang)}</b>
                  <span>{t('noQrHint', lang)}</span>
                  <a className={css.link} href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer">{t('openSettings', lang)}</a>
                </>)}
              </div>
            )}

            {(method === 'transfer' || (xferIn > 0 && c.banks.length > 0)) && (c.banksFailed ? <div role="alert" className={css.qr}><b>{t('banksNotLoaded', lang)}</b></div> : !c.banksLoaded ? <div className={css.empty}>{t('loading', lang)}</div> : c.banks.length === 0 ? (
              <div className={css.qr}>
                <b>{t('noBank', lang)}</b>
                <a className={css.link} href="/cafe?tab=settings" target="_blank" rel="noopener noreferrer">{t('openSettings', lang)}</a>
              </div>
            ) : c.banks.map(bank => {
              const picked = c.selectedBank === bank.id
              return (
                <button {...explained('payBank')} key={bank.id} aria-pressed={picked} className={`${css.bank} ${picked ? css.bankOn : ''}`} onClick={() => c.setSelectedBank(picked ? null : bank.id)}>
                  <span className={css.bankMark} style={{ backgroundColor: bank.color || 'var(--gold)' }} />
                  <span className={css.grow}>
                    <span className={css.strong}>{bank.name}</span>
                    <span className={css.sec} style={{ display: 'block' }}>{bank.account_number}{bank.account_name && ` · ${bank.account_name}`}</span>
                  </span>
                  {picked && <Icon name="check" />}
                </button>
              )
            }))}

            {byBank && (
              <label className={css.label} {...explained('slipRef')}>{t('slipRef', lang)}
                <input className={css.field} value={c.slipRef} onChange={e => c.setSlipRef(e.target.value)} />
              </label>
            )}

            <div className={css.two}>
              <button {...explained('payExtra')} className={css.btn} aria-expanded={c.showExtra} onClick={() => c.setShowExtra(x => !x)}>{t('extraInfo', lang)}</button>
              <div {...explained('receiptLang')} className={css.segment} role="group" aria-label={t('receiptLang', lang)} title={t('receiptLang', lang)}>
                {RECEIPT_LANGS.map(l => (
                  <button key={l.code} aria-pressed={c.receiptLang === l.code} className={c.receiptLang === l.code ? css.on : ''} onClick={() => c.setReceiptLang(l.code)}>{l.label}</button>
                ))}
              </div>
            </div>
            {c.showExtra && (<>
              <div className={css.two}>
                <label className={css.label}>{t('customerName', lang)}<input className={css.field} value={c.customer} onChange={e => c.setCustomer(e.target.value)} /></label>
                <label className={css.label}>{t('phone', lang)}<input className={css.field} inputMode="tel" placeholder="020xxxxxxx" value={c.phone} onChange={e => c.setPhone(e.target.value)} /></label>
                <label className={css.label}>{t('table', lang)}<input className={css.field} value={c.table} onChange={e => c.setTable(e.target.value)} /></label>
                <label className={css.label}>{t('note', lang)}<input className={css.field} value={c.staffNote} onChange={e => c.setStaffNote(e.target.value)} /></label>
              </div>
            </>)}
          </div>

          <div className={css.dialogFoot}>
            {c.needsMgrPin && c.approvedDiscount.current < sentDiscount && (
              <label className={css.label} {...explained('managerPin')}>{t('capPin', lang, { a: kip(sentDiscount, lang), b: kip(discountCapLak, lang) })}
                <input className={css.field} type="password" inputMode="numeric" autoComplete="off" disabled={loading} placeholder={t('managerPin', lang)}
                  value={c.mgrPin} onChange={e => c.setMgrPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </label>
            )}
            {/* this window covers the label in the top bar */}
            {/* not beside a refused price: "you can take money" would be wrong there */}
            {!props.online && !c.pricesRefused && (!props.isTestMode && c.needsMgrPin && c.approvedDiscount.current < sentDiscount
              ? <div role="alert" className={css.alert}>{t('capNoNet', lang)}</div>
              : <div role="status" className={css.note}>{t(props.isTestMode ? 'noNet' : byBank ? 'payNoNetBank' : 'payNoNet', lang)}</div>)}
            {c.errMsg && <div role="alert" className={css.alert}>{c.errMsg}</div>}
            <button {...explained('payConfirm')} className={`${css.btnMain} ${css.big}`} onClick={c.confirm} disabled={loading || !c.cashOk}>{confirmText}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
