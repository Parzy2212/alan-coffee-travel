'use client'

import { useEffect } from 'react'

// Chrome on Android puts its own "Add to home screen" bar over the page unless this event is stopped.
// Staff can still install the POS from its own menu, which listens for the event itself.
export function NoInstallBanner() {
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault()
    window.addEventListener('beforeinstallprompt', stop)
    return () => window.removeEventListener('beforeinstallprompt', stop)
  }, [])
  return null
}
