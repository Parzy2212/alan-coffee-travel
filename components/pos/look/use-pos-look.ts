'use client'

import { useSyncExternalStore } from 'react'

// Which look this device shows. A choice saved in the POS settings popup always wins. A device that
// never chose gets the new look if it is worked by finger (phone, tablet), else the classic one.
export type PosLook = 'classic' | 'new'

const KEY = 'pos_look'
const CHANGED = 'pos:look-changed'
// the main pointer is a finger: a Windows PC with a touch screen still counts as a mouse
const TOUCH = '(pointer: coarse)'

// Read once per page: a change made in another tab must not swap a payment window that is open here
let current: PosLook | null = null

function readPosLook(): PosLook {
  return current ??= savedPosLook()
}

function savedPosLook(): PosLook {
  let saved: string | null = null
  // a browser that blocks storage cannot remember a choice either: the default for the device is right
  try { saved = localStorage.getItem(KEY) } catch { /* storage blocked */ }
  if (saved === 'new' || saved === 'classic') return saved
  return matchMedia(TOUCH).matches ? 'new' : 'classic'
}

export function savePosLook(look: PosLook) {
  localStorage.setItem(KEY, look)
  current = look
  window.dispatchEvent(new Event(CHANGED))
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}

export function usePosLook(): PosLook {
  return useSyncExternalStore(subscribe, readPosLook, () => 'classic')
}

function subscribeTouch(onChange: () => void) {
  const query = matchMedia(TOUCH)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export function useTouchDevice(): boolean {
  return useSyncExternalStore(subscribeTouch, () => matchMedia(TOUCH).matches, () => false)
}
