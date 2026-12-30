import { getCached, setCache } from '@/lib/menu-cache'

// Tabs can be different browser processes: what one tab writes to localStorage reaches the other one later, also after the
// lock that was freed after it. IndexedDB does keep the order between tabs. So every change of the bill is followed by a
// number in both places: a tab that takes over reads it in IndexedDB and waits until localStorage shows it too. It then sees
// everything that was written before the number, because localStorage arrives in the order it was written.
const KEY = 'pos-bill-mark'
const LONGEST_WRITE_MS = 2000
const LONGEST_WAIT_MS = 5000
let last = 0

function markHere(): number | null {
  try { return Number(localStorage.getItem(KEY)) || 0 }
  catch (e) { console.warn('bill: storage blocked, nothing to wait for', e); return null }
}

// A device database that hangs must not stop the shop from selling. While it hangs it is not waited for again.
let hangs = false
async function inTime<T>(work: Promise<T>): Promise<T | null> {
  if (hangs) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<null>(done => {
    timer = setTimeout(() => {
      hangs = true
      void work.finally(() => { hangs = false })
      console.warn('bill: the device database does not answer, another tab may see an older bill')
      done(null)
    }, LONGEST_WRITE_MS)
  })
  try { return await Promise.race([work, tooLong]) } finally { clearTimeout(timer) }
}

export async function markBill() {
  const next = Math.max(last, markHere() ?? 0) + 1
  // not in localStorage: another tab would wait for a number that never comes
  try { localStorage.setItem(KEY, String(next)) }
  catch (e) { console.warn('bill: no mark for the other tabs', e); return }
  last = next
  await inTime(setCache(KEY, next))
}

export async function billArrived() {
  const sent = (await inTime(getCached<number>(KEY)))?.data ?? 0
  const arrived = () => { const now = markHere(); return now === null || now >= sent }
  const inOrder = arrived() || await new Promise<boolean>(done => {
    const look = () => { if (arrived()) end(true) }
    const end = (ok: boolean) => { window.removeEventListener('storage', look); clearTimeout(timer); done(ok) }
    const timer = setTimeout(() => end(arrived()), LONGEST_WAIT_MS)
    window.addEventListener('storage', look)
  })
  last = Math.max(last, sent)
  if (inOrder) return
  // a power cut can lose the last writes of localStorage only: they never come, and the next start must not wait for them
  console.warn('bill: the last change of the bill is not on this device')
  await markBill()
}
