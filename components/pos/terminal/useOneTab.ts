import { useCallback, useEffect, useRef, useState } from 'react'
import { NETWORK_TIMEOUT_MS } from '@/lib/network-status'
import { billArrived, markBill } from '@/components/pos/terminal/bill-mark'

const LOCK = 'alan-pos'
// Counts the times the POS came to this tab. A request that was sent before the POS moved away must not act on its answer,
// also when the POS is back here by then: the bill on screen is no longer the one it was about.
let here = false
let visit = 0
export function thisVisit() {
  const mine = visit
  const same = () => here && visit === mine
  return async () => same() && await posIsHere() && same()
}

const holderOf = async (lock: string) => (await navigator.locks.query()).held?.find(l => l.name === lock)?.clientId
// the name the browser gives this tab, read from a lock no other tab can have
let me: Promise<string | undefined> | null = null
async function askName() {
  const own = `alan-pos-tab-${crypto.randomUUID()}`
  return await navigator.locks.request(own, () => holderOf(own))
}
const thisTab = () => me ??= askName()
// The browser is asked, because the news of a stolen lock can come late.
async function posIsHere() {
  if (!navigator.locks) return true
  const id = await thisTab()
  return !!id && id === await holderOf(LOCK)
}

// Holding a bill and bringing it back change the bill on the server and on this device. A tab that takes over waits until
// that is done, so the bill is never in both places or in neither. The browser frees this lock too when a tab is gone.
const BILL_LOCK = 'alan-pos-bill'
const LONGEST_WAIT_MS = NETWORK_TIMEOUT_MS + 2000
// `work` gets a question to ask before it writes to the device: may this tab still do that? Not when it hung and another tab
// took the lock. It does not start at all when the POS is in another tab by now. What it wrote is marked before the lock is
// free, so the tab that takes over waits until it sees that.
export async function whileBillMoves(work: (mayWrite: () => Promise<boolean>) => Promise<void>) {
  if (!navigator.locks) return work(async () => true)
  const run = async () => {
    if (!await posIsHere()) return
    const mayWrite = async () => { const id = await thisTab(); return !!id && id === await holderOf(BILL_LOCK) }
    await work(mayWrite)
    if (await mayWrite()) await markBill()
  }
  try { await navigator.locks.request(BILL_LOCK, run) }
  catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
    console.warn('[POS] this tab hung, another one sells now', e)
  }
}
export async function billHasMoved() {
  if (!navigator.locks) return
  try { await navigator.locks.request(BILL_LOCK, { signal: AbortSignal.timeout(LONGEST_WAIT_MS) }, () => {}) }
  catch (e) {
    // longer than any request may take: that tab hangs, and must not stop the shop from selling
    console.warn('[POS] the other tab did not finish with its bill', e)
    await navigator.locks.request(BILL_LOCK, { steal: true }, () => {})
  }
  await billArrived()
}

// All tabs of a device share one bill (localStorage), so only one tab may sell. The browser keeps the lock and frees it by
// itself when a tab is closed or crashes. A tab that hangs keeps it until someone presses "use this tab".
export function useOneTab() {
  const [where, setWhere] = useState<'asking' | 'here' | 'elsewhere'>('asking')
  const takeRef = useRef<() => void>(() => {})

  useEffect(() => {
    const move = (now: 'here' | 'elsewhere') => {
      if (now === 'here' && !here) visit++
      here = now === 'here'
      setWhere(now)
    }
    // an old browser without locks sells as before
    if (!navigator.locks) { move('here'); return () => { here = false } }
    let left = false
    let release = () => {}
    let waiting = new AbortController()
    let newest = 0

    const ask = async (options: LockOptions) => {
      const mine = ++newest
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
        // AbortError: another tab took the lock, our own waiting was called off, or (a double tap) our own newer request took it
        if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
        if (held && !left && mine === newest) { move('elsewhere'); wait() }
      }
    }
    const wait = () => { waiting = new AbortController(); void ask({ signal: waiting.signal }) }
    takeRef.current = () => { waiting.abort(); void ask({ steal: true }) }
    void ask({ ifAvailable: true })
    return () => { left = true; here = false; waiting.abort(); release() }
  }, [])

  return { where, take: useCallback(() => takeRef.current(), []) }
}
