'use client'

import { useSyncExternalStore } from 'react'

// Which look this device shows. Chosen in the POS settings popup; every device starts with the classic one.
export type PosLook = 'classic' | 'new'

const KEY = 'pos_look'
const CHANGED = 'pos:look-changed'

// Read once per page: a change made in another tab must not swap a payment window that is open here
let current: PosLook | null = null

function readPosLook(): PosLook {
  return current ??= savedPosLook()
}

function savedPosLook(): PosLook {
  // a browser that blocks storage cannot remember a choice either: the default look is right
  try { return localStorage.getItem(KEY) === 'new' ? 'new' : 'classic' } catch { return 'classic' }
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
