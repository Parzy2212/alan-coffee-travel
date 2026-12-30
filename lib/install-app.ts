import { useSyncExternalStore } from 'react'
import { isPosPath } from '@/lib/pos-routes'
import { appBridge } from '@/lib/print/app-bridge'
import type { BeforeInstallPromptEvent } from '@/components/pos/terminal/types'

export type Device = 'android' | 'ios' | 'pc'

// Chrome offers the install once per page load, often on the login page, long before anyone opens the window
// that uses it. So it is kept here, outside every page. The visitor site is another app (travel.webmanifest):
// an offer made there would install the wrong one, so only an offer made on a POS page counts.
let offer: BeforeInstallPromptEvent | null = null
const readers = new Set<() => void>()
const tell = () => readers.forEach(f => f())
const subscribe = (f: () => void) => { readers.add(f); return () => { readers.delete(f) } }

export function watchInstallOffer() {
  const onOffer = (e: Event) => {
    e.preventDefault() // or Chrome on Android lays its own bar over the page
    offer = isPosPath(window.location.pathname) ? e as BeforeInstallPromptEvent : null
    tell()
  }
  const onInstalled = () => { offer = null; tell() }
  window.addEventListener('beforeinstallprompt', onOffer)
  window.addEventListener('appinstalled', onInstalled)
  return () => {
    window.removeEventListener('beforeinstallprompt', onOffer)
    window.removeEventListener('appinstalled', onInstalled)
  }
}

/** The browser can install by itself right now. Without it (iPhone, Firefox, already installed) people need the steps. */
export const useInstallOffer = () => useSyncExternalStore(subscribe, () => offer !== null, () => false)

/** Asks the browser to install. An offer works once; Chrome makes a new one when it is willing again. */
export async function installNow(): Promise<boolean> {
  const e = offer
  if (!e) return false
  offer = null; tell()
  await e.prompt()
  return (await e.userChoice).outcome === 'accepted'
}

// the Android printer app shows the page without saying it is an app
const runsAsApp = () => !!appBridge() || window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
/** True inside the installed app. Also true until the page has started, so the button does not flash there. */
export const useRunsAsApp = () => useSyncExternalStore(subscribe, runsAsApp, () => true)

export function thisDevice(): Device {
  const ua = navigator.userAgent
  if (/android/i.test(ua)) return 'android'
  // an iPad says it is a Mac, but no Mac has a touch screen
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  return 'pc'
}
