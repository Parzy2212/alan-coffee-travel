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

/** for what leaves the page without a link; false = the person wants to stay */
export function mayLeave() {
  agreed = !unsaved() || window.confirm('มีข้อมูลที่ยังไม่ได้บันทึก ออกจากหน้านี้เลยไหม')
  return agreed
}

// Back out of the back office gives no time to ask, so there is one more step under it with the same address: Back lands
// there first. Every step above it is marked, so there is only one.
function layFloor() {
  if (window.history.state?.backStep === 'page') return
  window.history.replaceState({ backStep: 'floor' }, '')
  window.history.pushState({ backStep: 'page' }, '')
}

/** a step for Back inside the back office */
export function pushStep(address: string) {
  window.history.pushState({ backStep: 'page' }, '', address)
}

/** Asks before leaving with something unsaved. A closed form is not counted. The browser's own question is not
 *  enough: it does not come for links that change the page without loading it, nor on an iPad. */
export function useUnsavedGuard() {
  useEffect(() => {
    const enter = (e: FocusEvent) => { if (isText(e.target) && !before.has(e.target)) before.set(e.target, typed(e.target)) }
    const leave = (e: BeforeUnloadEvent) => { if (!agreed && unsaved()) e.preventDefault() }
    // laid at the first tap or key, not on arrival: browsers skip steps that a page adds before it is used
    const key = () => { agreed = false; layFloor() }
    const back = () => {
      if (window.history.state?.backStep !== 'floor') return
      if (mayLeave()) window.history.back()
      else window.history.forward()
    }
    const click = (e: MouseEvent) => {
      agreed = false
      layFloor()
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      // the page stays open: a new tab, a download, a phone number, a tab of the back office
      if ((a.target && a.target !== '_self') || a.hasAttribute('download') || !a.protocol.startsWith('http') || 'inPage' in a.dataset) return
      if (!mayLeave()) e.preventDefault()
    }
    document.addEventListener('focusin', enter)
    document.addEventListener('click', click, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('popstate', back)
    window.addEventListener('beforeunload', leave)
    return () => {
      document.removeEventListener('focusin', enter); document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key, true); window.removeEventListener('popstate', back); window.removeEventListener('beforeunload', leave)
      before.clear(); agreed = false
    }
  }, [])
}
