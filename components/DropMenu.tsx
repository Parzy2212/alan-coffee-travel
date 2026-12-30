import type { ReactNode } from 'react'
import css from './back-office.module.css'

// The list of a ⋮ button. It opens upwards when the room below is too small, and never scrolls the page:
// then the ⋮ stays under the finger, and a second tap closes the list instead of pressing one of its lines.
const BELOW = 4
// wider: the last line often shuts someone out, and a finger lands a little beside the button
const ABOVE = 16
const EDGE = 4

const fit = (el: HTMLDivElement | null) => {
  if (!el?.parentElement) return
  const button = el.parentElement.getBoundingClientRect()
  const top = document.querySelector(`.${css.top}`)?.getBoundingClientRect().bottom ?? 0
  // on a wide screen the five places are a column at the side, not a bar below
  const places = document.querySelector(`.${css.places}`)?.getBoundingClientRect().top || window.innerHeight
  const below = places - button.bottom - BELOW - EDGE
  const above = button.top - top - ABOVE - EDGE
  const up = el.offsetHeight > below && above > below
  el.style.maxHeight = `${up ? above : below}px`
  el.style[up ? 'bottom' : 'top'] = `calc(100% + ${up ? ABOVE : BELOW}px)`
}

export function DropMenu({ minWidth, children }: { minWidth: number; children: ReactNode }) {
  return <div ref={fit} className={css.drop} style={{ minWidth }}>{children}</div>
}
