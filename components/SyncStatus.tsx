'use client'

import { useCallback, useEffect, useState } from 'react'
import { getPendingOrders, type OfflineOrder } from '@/lib/offline-queue'
import { useNetworkStatus } from '@/lib/network-status'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'

export function useSyncStatus() {
  const online = useNetworkStatus()
  const [bills, setBills] = useState<OfflineOrder[]>([])

  const refresh = useCallback(async () => {
    try { setBills((await getPendingOrders()).sort((a, b) => a.createdAt - b.createdAt)) } catch { /* storage blocked: a sale made without internet says so itself */ }
  }, [])

  useEffect(() => {
    void refresh()
    const id = setInterval(refresh, 5000)
    window.addEventListener('alan:queue-changed', refresh)
    return () => { clearInterval(id); window.removeEventListener('alan:queue-changed', refresh) }
  }, [refresh])

  return { online, bills, pending: bills.length }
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
