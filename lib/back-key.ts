import { useEffect, useRef } from 'react'

// Back gives no time to ask or to close anything, so there is one more step under the page with the same address: Back
// lands there first. Every step above it is marked, so there is only one.
export function layFloor(e?: Event) {
  // the Escape that Back itself sends is no tap of a person: a step laid for it would let the next Back leave
  if (e?.isTrusted === false || window.history.state?.backStep === 'page') return
  window.history.replaceState({ backStep: 'floor' }, '')
  window.history.pushState({ backStep: 'page' }, '')
}

const windowOpen = () => [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].some(el => el.checkVisibility())

/** Back does what Escape does, and leaves the page only when nothing is open and `mayLeave` says so. */
export function useBackCloses(mayLeave: () => boolean) {
  const ask = useRef(mayLeave)
  useEffect(() => { ask.current = mayLeave })
  useEffect(() => {
    const back = () => {
      if (window.history.state?.backStep !== 'floor') return
      if (ask.current() && !windowOpen()) { window.history.back(); return }
      ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      window.history.forward()
    }
    // laid at the first tap or key, not on arrival: browsers skip steps that a page adds before it is used
    document.addEventListener('click', layFloor, true)
    document.addEventListener('keydown', layFloor, true)
    window.addEventListener('popstate', back)
    return () => {
      document.removeEventListener('click', layFloor, true); document.removeEventListener('keydown', layFloor, true)
      window.removeEventListener('popstate', back)
    }
  }, [])
}
