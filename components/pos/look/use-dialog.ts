'use client'

import { useEffect, type RefObject } from 'react'

// Open dialogs of the new look, the top one last: only that one answers to keys
const stack: HTMLElement[] = []
const CAN_FOCUS = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'

// Focus moves into the dialog, Tab stays in it, and focus goes back to where it was afterwards.
// With onEscape the dialog keeps every key to itself, so no POS shortcut runs behind it. Leave it out
// when the POS shortcuts already know the dialog (payment, options, held bills...). A dialog that goes away with
// nobody touching it answers false to returnFocus: a key already on its way must not press the button that opened it.
export function useDialog(ref: RefObject<HTMLElement | null>, active = true, onEscape?: () => void, returnFocus?: () => boolean) {
  useEffect(() => {
    const el = ref.current
    if (!active || !el) return
    const before = document.activeElement
    stack.push(el)
    // the box itself, not its first button: Space and Enter belong to the POS shortcuts
    ;(el.querySelector<HTMLElement>('[data-autofocus]') ?? el).focus({ preventScroll: true })
    return () => {
      stack.splice(stack.indexOf(el), 1)
      if (returnFocus?.() !== false && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [ref, active, returnFocus])

  useEffect(() => {
    const el = ref.current
    if (!active || !el) return
    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== el) return
      if (e.key === 'Tab') {
        const all = [...el.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter(x => x.checkVisibility())
        const at = document.activeElement, inside = el.contains(at)
        // a classic window may lie on top and has its own order
        if (!inside && at !== document.body) return
        const edge = e.shiftKey ? all[0] : all.at(-1)
        if (!inside || at === edge || (e.shiftKey && at === el)) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus() }
        return
      }
      if (!onEscape) return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') onEscape()
      // the browser's own print, history and address bar windows, which the POS shortcuts normally replace
      else if (e.ctrlKey && ['p', 'h', 'l'].includes(e.key.toLowerCase())) e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ref, active, onEscape])
}
