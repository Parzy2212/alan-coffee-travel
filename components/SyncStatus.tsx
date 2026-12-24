'use client'

import { useCallback, useEffect, useState } from 'react'
import { getPendingCount } from '@/lib/offline-queue'
import { useNetworkStatus } from '@/lib/network-status'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'

export function useSyncStatus() {
  const online = useNetworkStatus()
  const [pending, setPending] = useState(0)

  const refresh = useCallback(async () => {
    try { setPending(await getPendingCount()) } catch {}
  }, [])

  useEffect(() => {
    void refresh()
    const id = setInterval(refresh, 5000)
    window.addEventListener('alan:queue-changed', refresh)
    return () => { clearInterval(id); window.removeEventListener('alan:queue-changed', refresh) }
  }, [refresh])

  return { online, pending }
}

export function SyncStatus() {
  const { lang } = useLang()
  const { online, pending } = useSyncStatus()
  if (pending === 0 && online) return null

  const color  = online ? '#f59e0b' : '#ff6b6b'
  const dot    = online ? '🟡' : '🔴'
  const label  = online ? t('toSend', lang, { n: pending }) : t('noNet', lang)

  return (
    <div title={label} style={{
      display: 'flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 20,
      backgroundColor: `${color}18`, border: `1px solid ${color}44`,
      fontSize: 11, fontWeight: 600, color,
      cursor: 'default',
    }}>
      <span style={{ fontSize: 9 }}>{dot}</span>
      {label}
    </div>
  )
}
