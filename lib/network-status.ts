'use client'

import { useEffect, useState } from 'react'

// how long the POS waits for any answer. Here and not in the POS helpers: public pages load this file too
export const NETWORK_TIMEOUT_MS = 10000
const ASK_AGAIN_MS = 5000

// Ping our own API to determine real connectivity.
// On a POS running on localhost, navigator.onLine may be false (no internet
// gateway) while the Next.js server itself is perfectly reachable.
// Slow is not offline: a broken connection fails at once, and an answer may take as long as a sale is given,
// because while this says "offline" the bills waiting on the device are not sent.
async function pingServer(): Promise<boolean> {
  try {
    const res = await fetch('/api/ping', { cache: 'no-store', signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS) })
    return res.ok
  } catch {
    return false
  }
}

export function useNetworkStatus() {
  // Start optimistic — avoids flashing "offline" on initial mount before the
  // first ping completes. POS is almost always functional even without internet.
  const [online, setOnline] = useState(true)

  useEffect(() => {
    let latest = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    // anything newer makes the answer of an earlier question worthless
    const forget = () => { latest++; clearTimeout(timer) }

    const ask = async () => {
      forget()
      const mine = latest
      const ok = await pingServer()
      if (mine !== latest) return
      setOnline(ok)
      // Wi-Fi that stays connected while the internet is gone never fires "online" when it is back: keep asking,
      // or the bills waiting on this device are not sent until someone reloads the page
      if (!ok) timer = setTimeout(ask, ASK_AGAIN_MS)
    }

    // Wait 1.5 s then verify with a real fetch — avoids false positive from
    // brief handoffs (e.g. laptop waking from sleep on Wi-Fi).
    const askSoon = () => { forget(); timer = setTimeout(ask, 1500) }
    // believed at once, and checked: Wi-Fi can be back while the internet is not
    const handleOnline = () => { setOnline(true); askSoon() }

    // Always verify on mount: navigator.onLine is false on localhost-only setups whose server is responsive.
    void ask()
    window.addEventListener('online',  handleOnline)
    window.addEventListener('offline', askSoon)

    return () => {
      forget()
      window.removeEventListener('online',  handleOnline)
      window.removeEventListener('offline', askSoon)
    }
  }, [])

  return online
}
