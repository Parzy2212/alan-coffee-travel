import { useEffect } from 'react'

type TextField = HTMLInputElement | HTMLTextAreaElement

// what each text field held when it was first entered
const before = new Map<TextField, string>()

const isText = (el: EventTarget | null): el is TextField =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'number', 'tel', 'email'].includes(el.type) && !('filter' in el.dataset))
// MoneyInput drops its thousands marks while it is being typed in
const typed = (el: TextField) => el.value.replace(/,/g, '')

/** a save succeeded: what the forms on screen show is no longer unsaved (forms on hidden tabs still are) */
export function markSaved() {
  before.forEach((_, el) => { if (el.offsetParent) before.delete(el) })
}

/** the browser asks before it leaves a page with typed text that was not saved. A closed form is not counted. */
export function useUnsavedGuard() {
  useEffect(() => {
    const enter = (e: FocusEvent) => { if (isText(e.target) && !before.has(e.target)) before.set(e.target, typed(e.target)) }
    const leave = (e: BeforeUnloadEvent) => {
      if ([...before].some(([el, was]) => el.isConnected && typed(el) !== was)) e.preventDefault()
    }
    document.addEventListener('focusin', enter)
    window.addEventListener('beforeunload', leave)
    return () => { document.removeEventListener('focusin', enter); window.removeEventListener('beforeunload', leave); before.clear() }
  }, [])
}
