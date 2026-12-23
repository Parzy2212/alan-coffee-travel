'use client'

import { useSyncExternalStore } from 'react'

// Which look this device shows. Chosen in the POS settings popup; every device starts with the classic one.
export type PosLook = 'classic' | 'new'

const KEY = 'pos_look'
const CHANGED = 'pos:look-changed'

function readPosLook(): PosLook {
  try { return localStorage.getItem(KEY) === 'new' ? 'new' : 'classic' } catch { return 'classic' }
}

export function savePosLook(look: PosLook) {
  localStorage.setItem(KEY, look)
  window.dispatchEvent(new Event(CHANGED))
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener('storage', onChange)
  return () => { window.removeEventListener(CHANGED, onChange); window.removeEventListener('storage', onChange) }
}

export function usePosLook(): PosLook {
  return useSyncExternalStore(subscribe, readPosLook, () => 'classic')
}
