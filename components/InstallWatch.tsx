'use client'

import { useEffect } from 'react'
import { watchInstallOffer } from '@/lib/install-app'

/** Listens on every page, shows nothing: the app is installed from a button people press (InstallApp). */
export function InstallWatch() {
  useEffect(watchInstallOffer, [])
  return null
}
