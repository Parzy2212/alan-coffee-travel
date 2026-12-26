import { useEffect, useId } from 'react'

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

// forms that compare what they hold with what is saved: buttons, switches and lists leave no typed text behind
const changed = new Set<string>()
export function useUnsaved(isChanged: boolean) {
  const id = useId()
  useEffect(() => {
    if (!isChanged) return
    changed.add(id)
    return () => { changed.delete(id) }
  }, [id, isChanged])
}

const unsaved = () => changed.size > 0 || [...before].some(([el, was]) => el.isConnected && typed(el) !== was)

// "leave" was answered on our own question, so the browser does not ask the same again
let agreed = false

/** for a button that leaves the page; false = the person wants to stay */
export function mayLeave() {
  agreed = !unsaved() || window.confirm('มีข้อมูลที่ยังไม่ได้บันทึก ออกจากหน้านี้เลยไหม')
  return agreed
}

/** a reload the page does by itself after saving */
export function leaveWithoutAsking() { agreed = true }

/** Asks before leaving with something unsaved. A closed form is not counted. The browser's own question is not
 *  enough: it does not come for links that change the page without loading it, nor on an iPad. */
export function useUnsavedGuard() {
  useEffect(() => {
    const enter = (e: FocusEvent) => { if (isText(e.target) && !before.has(e.target)) before.set(e.target, typed(e.target)) }
    const leave = (e: BeforeUnloadEvent) => { if (!agreed && unsaved()) e.preventDefault() }
    const click = (e: MouseEvent) => {
      agreed = false
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      // the page stays open: a new tab, a download, a phone number, a tab of the back office
      if ((a.target && a.target !== '_self') || a.hasAttribute('download') || !a.protocol.startsWith('http') || 'inPage' in a.dataset) return
      if (!mayLeave()) e.preventDefault()
    }
    document.addEventListener('focusin', enter)
    document.addEventListener('click', click, true)
    window.addEventListener('beforeunload', leave)
    return () => {
      document.removeEventListener('focusin', enter); document.removeEventListener('click', click, true); window.removeEventListener('beforeunload', leave)
      before.clear(); agreed = false
    }
  }, [])
}
