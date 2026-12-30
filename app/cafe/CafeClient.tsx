'use client'

import { useCallback, useEffect, useState, type ComponentType } from 'react'
import { Frame } from '@/components/BackOffice'
import { LoadError, LoadingSpinner } from '@/components/cafe/shared'
import { CAFE_TABS, cafeAddress, locate } from '@/lib/app-nav'
import { pushStep } from '@/lib/unsaved'

type TabProps = { onSwitchToRecipeCost: () => void }

const TABS = {
  dashboard:     () => import('@/components/cafe/DashboardTab').then(m => m.default),
  menu:          () => import('@/components/cafe/MenuTab').then(m => m.default),
  categories:    () => import('@/components/cafe/CategoriesTab').then(m => m.default),
  'recipe-cost': () => import('@/components/cafe/RecipeCostTab').then(m => m.default),
  stock:         () => import('@/components/cafe/StockTab').then(m => m.default),
  staff:         () => import('@/components/cafe/StaffTab').then(m => m.default),
  schedule:      () => import('@/components/cafe/ScheduleTab').then(m => m.default),
  settings:      () => import('@/components/cafe/SettingsTab').then(m => m.default),
  // hidden until they work: not in lib/app-nav.ts, so no address opens them
  customers:     () => import('@/components/cafe/CustomersTab').then(m => m.CustomersTab),
  finance:       () => import('@/components/cafe/FinanceTab').then(m => m.default),
  ai:            () => import('@/components/cafe/AITab').then(m => m.default),
  audit:         () => import('@/components/cafe/AuditTab').then(m => m.default),
} satisfies Record<string, () => Promise<ComponentType<TabProps>>>
type Tab = keyof typeof TABS

function tabInAddress(): Tab {
  const t = new URLSearchParams(window.location.search).get('tab')
  return t && CAFE_TABS.includes(t) ? t as Tab : 'dashboard'
}

function LazyTab({ tab, ...props }: TabProps & { tab: Tab }) {
  const [Page, setPage] = useState<ComponentType<TabProps> | null>(null)
  const [failed, setFailed] = useState(false)

  const open = useCallback(async () => {
    setFailed(false)
    try {
      const loaded = await TABS[tab]()
      setPage(() => loaded)
    } catch (e) {
      setFailed(true)
      // with internet the file is gone because of a new version: app/layout.tsx loads the page again for an error nobody handled
      if (navigator.onLine) throw e
    }
  }, [tab])
  useEffect(() => { void open() }, [open])

  if (Page) return <Page {...props} />
  if (failed) return <LoadError what="หน้านี้" error="เช็คอินเทอร์เน็ตแล้วลองใหม่" onRetry={() => void open()} />
  return <LoadingSpinner />
}

export default function CafeClient() {
  const [tab, setTab] = useState<Tab>(tabInAddress)
  const [visited, setVisited] = useState<Tab[]>([tab])

  const showTab = useCallback((t: Tab) => {
    setTab(t)
    setVisited(prev => prev.includes(t) ? prev : [...prev, t])
  }, [])

  // each tab is a step in the browser's history, so Back returns to the one before. The address is asked, not the
  // state: with quick presses the state is still the one before
  function switchTab(t: Tab) {
    if (t !== tabInAddress()) pushStep(cafeAddress(t))
    showTab(t)
    window.scrollTo(0, 0)
  }

  useEffect(() => {
    if (tabInAddress() === 'dashboard' && window.location.search.includes('tab=')) window.history.replaceState(window.history.state, '', '/cafe')
    const back = () => showTab(tabInAddress())
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [showTab])

  // One page for every tab, so the browser tab name has to follow the open one. Next puts the page's own
  // name back at some point after loading (no event tells when), hence the observer.
  useEffect(() => {
    const title = `${locate(cafeAddress(tab), false).title} — Alan Cafe OS`
    const apply = () => { if (document.title !== title) document.title = title }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [tab])

  return (
    <Frame tab={tab} onTab={t => switchTab(t as Tab)}>
      {/* a tab that was opened stays mounted (hidden), so going back and forth keeps what was typed in it */}
      {visited.map(t => (
        <div key={t} style={{ display: t === tab ? undefined : 'none' }}>
          <LazyTab tab={t} onSwitchToRecipeCost={() => switchTab('recipe-cost')} />
        </div>
      ))}
    </Frame>
  )
}
