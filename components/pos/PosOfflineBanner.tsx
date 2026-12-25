'use client'
import { OfflineIndicator } from '@/components/OfflineIndicator'
import { usePosLook } from '@/components/pos/look/use-pos-look'

// The new look says "no internet" in its top bar and on the PIN screen; this banner would cover the buttons of that bar.
export function PosOfflineBanner() {
  return usePosLook() === 'classic' ? <OfflineIndicator /> : null
}
