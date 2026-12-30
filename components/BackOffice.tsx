'use client'

import { useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { AuthGuard } from '@/components/AuthGuard'
import { NavLink, PlaceLinks } from '@/components/AppNav'
import { cafeAddress, locate, shownTo } from '@/lib/app-nav'
import { useSoloMode } from '@/lib/solo-mode'
import { useNetworkStatus } from '@/lib/network-status'
import { mayLeave, useUnsavedGuard } from '@/lib/unsaved'
import css from './back-office.module.css'

type FrameProps = {
  children: ReactNode
  /** forms and notices that are hard to read across a whole computer screen */
  narrow?: boolean
  /** /cafe holds several pages: which one is open, and what opens another */
  tab?: string
  onTab?: (tab: string) => void
}

function SignedIn() {
  const { user, signOut } = useAuth()
  const router = useRouter()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')
  const name = user?.user_metadata?.full_name as string | undefined

  async function leave() {
    if (!mayLeave()) return
    setLeaving(true)
    setError('')
    try {
      await signOut()
      router.replace('/login')
    } catch (e) {
      console.error('[BackOffice] sign out', e)
      setError('ออกจากระบบไม่ได้ เช็คอินเทอร์เน็ตแล้วกดอีกครั้ง')
      setLeaving(false)
    }
  }

  return (
    <div className={css.who}>
      <div>{name}<small>{user?.email}</small></div>
      <button className={css.plain} onClick={() => void leave()} disabled={leaving}>{leaving ? 'กำลังออก...' : 'ออกจากระบบ'}</button>
      {error && <div role="alert">{error}</div>}
    </div>
  )
}

/** for a page that is already behind AuthGuard */
export function Frame({ children, narrow, tab, onTab }: FrameProps) {
  useUnsavedGuard()
  const pathname = usePathname()
  const { solo, override } = useSoloMode()
  const online = useNetworkStatus()
  const address = tab === undefined ? pathname : cafeAddress(tab)
  const { place, title, parts } = locate(address, solo)
  const rows = place.rows.filter(shownTo(solo))
  const onSettings = place.icon === 'sliders'
  // a page opened from a row has its own work to do; the rows are on the pages of the strip
  const showRows = place.parts.some(p => p.href === address)

  return (
    <div className={`site staff-look ${css.frame}`}>
      <div className={css.top}>
        <header className={css.head}>
          <h1>{title}</h1>
          <a href="/pos" className={css.sell}>หน้าขาย</a>
        </header>
        {!online && <div role="status" className={css.offline}>ไม่มีเน็ต ตอนนี้ยังบันทึกอะไรไม่ได้</div>}
        {parts.length > 1 && (
          <nav aria-label={`ส่วนของ${place.label}`} className={css.parts} data-swipe>
            {parts.map(p => <NavLink key={p.href} href={p.href} onTab={onTab} aria-current={p.href === address ? 'page' : undefined}>{p.label}</NavLink>)}
          </nav>
        )}
      </div>
      <nav aria-label="เมนูหลัก" className={css.places}><PlaceLinks solo={solo} address={address} onTab={onTab} /></nav>
      <main className={`${css.main} ${narrow ? css.narrow : ''}`}>
        {place.icon === 'user' && solo && (
          <div className={css.hint}>โหมดร้านคนเดียว<button className={css.plain} onClick={override}>เปิดเมนูทีมงาน</button></div>
        )}
        {showRows && onSettings && (
          <div className={css.card}>
            <SignedIn />
            {rows.map(r => <a key={r.href} href={r.href}>{r.label}</a>)}
          </div>
        )}
        {showRows && !onSettings && rows.length > 0 && (
          <div className={css.rows}>{rows.map(r => <a key={r.href} href={r.href}>{r.label}</a>)}</div>
        )}
        {children}
      </main>
    </div>
  )
}

export function BackOffice(props: FrameProps) {
  return <AuthGuard><Frame {...props} /></AuthGuard>
}
