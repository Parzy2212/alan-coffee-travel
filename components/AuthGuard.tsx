'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { MAIN } from '@/lib/site-colors'
import { useAuth } from '@/contexts/AuthContext'

export function AuthGuard({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading && !session) {
      const next = window.location.pathname + window.location.search
      router.replace(`/login?next=${encodeURIComponent(next)}`)
    }
  }, [session, loading, router])

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        backgroundColor: 'var(--site-bg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        gap: 16,
      }}>
        <div style={{ color: MAIN, fontSize: 24, fontWeight: 800, letterSpacing: '-0.5px' }}>
          Alan
        </div>
        <div style={{ color: 'var(--site-mute)', fontSize: 13 }}>กำลังโหลด...</div>
      </div>
    )
  }

  if (!session) return null

  return <>{children}</>
}
