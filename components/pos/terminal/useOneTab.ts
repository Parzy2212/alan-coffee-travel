import { useCallback, useEffect, useRef, useState } from 'react'

const LOCK = 'alan-pos'
// A payment that is still being sent when the POS moves away reads this: its answer belongs to the other tab then.
let here = false
export const posIsHere = () => here

// All tabs of a device share one bill (localStorage), so only one tab may sell. The browser keeps the lock and frees it by
// itself when a tab is closed or crashes. A tab that hangs keeps it until someone presses "use this tab".
export function useOneTab() {
  const [where, setWhere] = useState<'asking' | 'here' | 'elsewhere'>('asking')
  const takeRef = useRef<() => void>(() => {})

  useEffect(() => {
    const move = (now: 'here' | 'elsewhere') => { here = now === 'here'; setWhere(now) }
    // an old browser without locks sells as before
    if (!navigator.locks) { move('here'); return () => { here = false } }
    let left = false
    let release = () => {}
    let waiting = new AbortController()

    const ask = async (options: LockOptions) => {
      let held = false
      try {
        await navigator.locks.request(LOCK, options, async lock => {
          if (left) return
          if (!lock) { move('elsewhere'); wait(); return }
          held = true
          move('here')
          await new Promise<void>(done => { release = done })
        })
      } catch (e) {
        // AbortError: another tab took the lock, or our own waiting was called off
        if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
        if (held && !left) { move('elsewhere'); wait() }
      }
    }
    const wait = () => { waiting = new AbortController(); void ask({ signal: waiting.signal }) }
    takeRef.current = () => { waiting.abort(); void ask({ steal: true }) }
    void ask({ ifAvailable: true })
    return () => { left = true; here = false; waiting.abort(); release() }
  }, [])

  return { where, take: useCallback(() => takeRef.current(), []) }
}
