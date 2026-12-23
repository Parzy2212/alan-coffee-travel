'use client'

import { useCallback, useRef, useState, type RefObject } from 'react'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import type { ActiveEmployee } from '@/lib/active-employee'
import { useClockOut } from '@/components/pos/ActiveEmployeeBadge'
import { SyncStatus } from '@/components/SyncStatus'
import { PosClockDisplay } from '@/components/pos/terminal/PosClockDisplay'
import { explained, EXPLAIN_UI } from '@/components/pos/look/ExplainMode'
import { HELP_UI } from '@/lib/help-text'
import { Dialog } from '@/components/pos/look/Dialog'
import { useDialog } from '@/components/pos/look/use-dialog'
import { useTouchDevice } from '@/components/pos/look/use-pos-look'
import { Icon } from '@/components/pos/look/icons'
import cat from '@/components/pos/cat.png'
import css from '@/app/pos/look.module.css'

const LANGS: { code: Lang; label: string }[] = [{ code: 'th', label: 'ไทย' }, { code: 'lo', label: 'ລາວ' }, { code: 'en', label: 'EN' }]

export type TopBarProps = {
  searchInputRef: RefObject<HTMLInputElement | null>
  searchQuery: string
  setSearchQuery: (q: string) => void
  queueCount: number
  todayCount: number
  heldCount: number
  onQueue: () => void
  onHeld: () => void
  onShift: () => void
  employee: ActiveEmployee | null
  onClockOut: () => void
  testMode: boolean
  onTestMode: () => void
  onSettings: () => void
  onShortcuts: () => void
  onReport: () => void
  // null = this browser does not offer installing
  onInstall: (() => void) | null
  // null = cashier: the main menu is for managers and owners
  onAppMenu: (() => void) | null
  explaining: boolean
  onExplain: () => void
  moreBtnRef: RefObject<HTMLButtonElement | null>
}

export function TopBar(p: TopBarProps) {
  const { lang, setLang } = useLang()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const closeMenu = useCallback(() => setOpen(false), [])
  useDialog(menuRef, open, closeMenu)
  const go = (fn: () => void) => () => { setOpen(false); fn() }
  const heldBadge = p.heldCount > 0 && <span className={css.count}>{p.heldCount}</span>
  const queueNumber = p.queueCount > 0 ? p.queueCount : p.todayCount
  // a touch screen has no "/" key to tell about
  const searchLabel = t(useTouchDevice() ? 'searchMenu' : 'searchMenuKey', lang)

  return (
    <header className={css.top}>
      <img src={cat.src} alt="Alan" className={`${css.cat} ${css.wideOnly}`} />
      <div className={css.search} {...explained('search')}>
        <Icon name="search" />
        <input ref={p.searchInputRef} value={p.searchQuery} onChange={e => p.setSearchQuery(e.target.value)}
          placeholder={searchLabel} aria-label={searchLabel} />
        {p.searchQuery && <button onClick={() => p.setSearchQuery('')} aria-label={t('clearSearch', lang)}><Icon name="close" /></button>}
      </div>
      <SyncStatus />
      <button {...explained('queue')} className={css.topBtn} onClick={p.onQueue}>{t('queueShort', lang)}{queueNumber > 0 && <span className={css.count}>{queueNumber}</span>}</button>
      <button {...explained('heldBills')} className={`${css.topBtn} ${css.wideOnly}`} onClick={p.onHeld}>{t('heldBills', lang)}{heldBadge}</button>
      {p.employee && <StaffButton employee={p.employee} onClockOut={p.onClockOut} className={`${css.topBtn} ${css.wideOnly}`} />}
      <button {...explained('shift')} className={`${css.topBtn} ${css.wideOnly}`} onClick={p.onShift}>{t('shift', lang)}</button>
      <button {...EXPLAIN_UI} className={`${css.topBtn} ${p.explaining ? css.topOn : ''}`} onClick={p.onExplain} aria-pressed={p.explaining} aria-label={HELP_UI[lang].button}>
        <span className={css.wideOnly}>{HELP_UI[lang].button}</span><span className={css.phoneOnly} aria-hidden="true">?</span>
      </button>
      <button {...explained('more')} ref={p.moreBtnRef} className={css.topBtn} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={t('more', lang)}><Icon name="more" /></button>

      {open && (
        <div className={css.menuShade} onClick={e => { if (e.target === e.currentTarget) closeMenu() }}>
          <div ref={menuRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('more', lang)} className={css.menu}>
            <div className={css.menuPart}>
              <div className={css.row} style={{ marginBottom: 8 }}><Clock /></div>
              <div className={css.segment} role="group" aria-label={t('language', lang)}>
                {LANGS.map(l => (
                  <button key={l.code} aria-pressed={lang === l.code} className={lang === l.code ? css.on : ''} onClick={() => setLang(l.code)}>{l.label}</button>
                ))}
              </div>
            </div>
            {/* the dialog it opens lives here, so the menu stays open behind it */}
            {p.employee && <StaffButton employee={p.employee} onClockOut={p.onClockOut} className={css.phoneOnly} />}
            <button className={css.phoneOnly} onClick={go(p.onHeld)}>{t('heldBills', lang)}{heldBadge}</button>
            <button className={css.phoneOnly} onClick={go(p.onShift)}>{t('shift', lang)}</button>
            {p.onAppMenu && <button onClick={go(p.onAppMenu)}>{t('mainMenu', lang)}</button>}
            <button onClick={go(p.onTestMode)}>{t(p.testMode ? 'testOff' : 'testOn', lang)}</button>
            <button onClick={go(p.onSettings)}>{t('settings', lang)}</button>
            <button onClick={go(p.onShortcuts)}>{t('shortcuts', lang)}</button>
            <button onClick={go(p.onReport)}>{t('rpTitle', lang)}</button>
            {p.onInstall && <button onClick={go(p.onInstall)}>{t('install', lang)}</button>}
          </div>
        </div>
      )}
    </header>
  )
}

// The classic clock is gold on black, so it keeps a black plate here
function Clock() {
  return <span className={`${css.night} ${css.row}`} style={{ padding: '6px 12px', borderRadius: 8 }}><PosClockDisplay /></span>
}

function StaffButton({ employee, onClockOut, className }: { employee: ActiveEmployee; onClockOut: () => void; className: string }) {
  const { lang } = useLang()
  const { confirming, setConfirming, loading, err, setErr, handleClockOut } = useClockOut({ employee, onClockOut })
  // while it is saving the answer must be seen, or a failed clock-out would go unnoticed
  const close = () => { if (loading) return; setErr(''); setConfirming(false) }
  const since = new Date(employee.clockedInAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <button {...explained('staff')} className={className} onClick={() => setConfirming(true)} title={`${employee.name} · ${t('inSince', lang, { t: since })}`}>
        <span className={css.row}><Icon name="user" /><span className={`${css.cut} ${css.topName}`}>{employee.name}</span></span>
      </button>
      {confirming && (
        <Dialog narrow ownKeys title={t('leaveShift', lang)} sub={`${employee.name} · ${t('inSince', lang, { t: since })}`} onClose={close}
          foot={<>
            {err && <div role="alert" className={css.alert}>{err}<br />{t('leaveWarn', lang)}</div>}
            <button className={css.btnMain} onClick={handleClockOut} disabled={loading}>{loading ? t('saving', lang) : t(err ? 'retry' : 'confirm', lang)}</button>
            {err && <button className={css.btn} onClick={() => { close(); onClockOut() }}>{t('leaveUnsaved', lang)}</button>}
            <button className={css.btn} onClick={close} disabled={loading}>{t('cancel', lang)}</button>
          </>} />
      )}
    </>
  )
}
