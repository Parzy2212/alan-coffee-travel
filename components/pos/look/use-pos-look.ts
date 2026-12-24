'use client'

import { useSyncExternalStore } from 'react'

// Which look this device shows: the new one, unless the classic one was chosen in the POS settings popup.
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
  // a browser that blocks storage cannot remember a choice either
  try { saved = localStorage.getItem(KEY) } catch { /* storage blocked */ }
  return saved === 'classic' ? 'classic' : 'new'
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
  return useSyncExternalStore(subscribe, readPosLook, () => 'new')
}

function subscribeTouch(onChange: () => void) {
  const query = matchMedia(TOUCH)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export function useTouchDevice(): boolean {
  return useSyncExternalStore(subscribeTouch, () => matchMedia(TOUCH).matches, () => false)
}
