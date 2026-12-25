'use client'

import { createContext, useEffect, useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { HELP, HELP_UI, type HelpId } from '@/lib/help-text'
import { t } from '@/lib/pos-i18n'
import css from '@/app/pos/look.module.css'

// Marks a control with its explanation: <button {...explained('holdBill')}>
export const explained = (id: HelpId) => ({ 'data-help': id })
// Marks what still works while explaining: the switch itself and its strip
export const EXPLAIN_UI = { 'data-help-ui': '' }

// for a window that covers the switch in the top bar and so needs its own
export const ExplainSwitch = createContext<{ on: boolean; toggle: () => void }>({ on: false, toggle: () => {} })

const isHelpId = (id: string | undefined): id is HelpId => id !== undefined && Object.hasOwn(HELP, id)
// Everything that could start an action. Caught on window before React or any shortcut handler sees it.
const BLOCKED = ['click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend',
  'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'submit', 'paste', 'drop'] as const
// the POS uses these with Ctrl; other Ctrl keys (reload, zoom) belong to the browser
const POS_CTRL_KEYS = ['p', 'h', 'l']

// While mounted, a tap explains a control and never runs it.
export function ExplainMode({ onClose, onReport }: { onClose: () => void; onReport: () => void }) {
  const { lang } = useLang()
  const ui = HELP_UI[lang]
  const [shown, setShown] = useState<{ id: HelpId; box: DOMRect } | null>(null)

  useEffect(() => {
    const explain = (target: Element | null) => {
      const el = target?.closest<HTMLElement>('[data-help]')
      const id = el?.dataset.help
      setShown(el && isHelpId(id) ? { id, box: el.getBoundingClientRect() } : null)
    }
    const block = (e: Event) => {
      const target = e.target instanceof Element ? e.target : null
      const ownUi = !!target?.closest('[data-help-ui]')
      if (e instanceof KeyboardEvent) {
        // no shortcut may see the key; the browser keeps Tab, reload and the like
        e.stopImmediatePropagation()
        if (e.type !== 'keydown') return
        if (e.key === 'Escape') { onClose(); return }
        if (e.key === 'Tab' || ['F5', 'F11', 'F12'].includes(e.key)) return
        if ((e.ctrlKey || e.metaKey) && !POS_CTRL_KEYS.includes(e.key.toLowerCase())) return
        if (ownUi) return
        e.preventDefault()
        if (e.key === 'Enter' || e.key === ' ') explain(target)
        return
      }
      if (ownUi) return
      e.stopImmediatePropagation()
      // touchstart keeps its default, or the menu could not be scrolled
      if (e.type !== 'touchstart' && e.cancelable) e.preventDefault()
      // pointerup, because a disabled button never sends a click. The click after it is not a second tap: on
      // touch it lands on what was under the card just closed. A click without a pointer (screen reader) has detail 0.
      if (e.type === 'pointerup' || (e instanceof MouseEvent && e.type === 'click' && e.detail === 0)) explain(target)
    }
    // a long text scrolls inside its own card
    const hide = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('[role=status]'))) setShown(null) }
    for (const type of BLOCKED) window.addEventListener(type, block, { capture: true, passive: false })
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      for (const type of BLOCKED) window.removeEventListener(type, block, { capture: true })
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [onClose])

  const text = shown && HELP[shown.id][lang]
  return (
    <>
      <div className={css.helpBar} {...EXPLAIN_UI}>
        <span className={css.wideOnly}>{ui.on}</span><span className={css.phoneOnly}>{ui.onShort}</span>
        {/* whoever meets a broken screen looks for help here first, not behind the three dots */}
        <button className={css.helpClose} onClick={() => { onClose(); onReport() }}>{t('rpTitle', lang)}</button>
        <button className={css.helpClose} onClick={onClose}>{ui.close}</button>
      </div>
      {shown && <div className={css.helpRing} style={{ left: shown.box.left, top: shown.box.top, width: shown.box.width, height: shown.box.height }} />}
      <div role="status">
        {shown && text && (
          <div className={css.helpTip} style={tipPlace(shown.box)}>
            <b>{text.name}</b>
            <dl>
              <dt>{ui.what}</dt><dd>{text.what}</dd>
              <dt>{ui.when}</dt><dd>{text.when}</dd>
              <dt>{ui.undo}</dt><dd>{text.undo}</dd>
            </dl>
          </div>
        )}
      </div>
    </>
  )
}

// Over or under the control, whichever side has more room, and always inside the screen
function tipPlace(box: DOMRect): React.CSSProperties {
  const width = Math.min(350, innerWidth - 24)
  const left = Math.min(Math.max(12, box.left + box.width / 2 - width / 2), innerWidth - width - 12)
  const below = innerHeight - box.bottom, above = box.top
  return above > below
    ? { width, left, bottom: innerHeight - box.top + 12, maxHeight: above - 24 }
    : { width, left, top: box.bottom + 12, maxHeight: below - 24 }
}
