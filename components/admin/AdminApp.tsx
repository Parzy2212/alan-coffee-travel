'use client'
import { useState, type ReactNode } from 'react'
import { useAdminList } from './api'
import type { Guide, Message, Place, StaffReport, Trip } from './types'
import { PlacesTab } from './PlacesTab'
import { GuidesTab } from './GuidesTab'
import { TripsTab } from './TripsTab'
import { MessagesTab, isNew } from './MessagesTab'
import { ReportsList } from './ReportsList'
import { SettingsTab } from './SettingsTab'
import { StatsTab } from './StatsTab'
import { Chips, ErrorBox, Sheet, useChange } from './ui'
import s from './admin.module.css'

type Tab = 'places' | 'guides' | 'trips' | 'messages' | 'stats' | 'settings'
const TABS: { key: Tab; label: string; icon: ReactNode }[] = [
  { key: 'places', label: 'สถานที่', icon: <><path d="M12 21s7-6.3 7-11.5a7 7 0 1 0-14 0C5 14.7 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></> },
  { key: 'guides', label: 'ไกด์', icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></> },
  { key: 'trips', label: 'ทริป', icon: <><path d="M4 20 10 8l4 7 2-3 4 8z" /><circle cx="17" cy="6" r="2" /></> },
  { key: 'messages', label: 'ข้อความ', icon: <path d="M4 5h16v11H9l-5 4z" /> },
  { key: 'stats', label: 'สถิติ', icon: <path d="M5 20v-6M12 20V5M19 20v-9M3 20h18" /> },
  { key: 'settings', label: 'ตั้งค่าเว็บ', icon: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></> },
]

export function AdminApp() {
  const [tab, setTab] = useState<Tab>('places')
  const [formOpen, setFormOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const places = useAdminList<Place>('destinations')
  const guides = useAdminList<Guide>('guides')
  const trips = useAdminList<Trip>('experiences')
  const messages = useAdminList<Message>('inquiries')
  const reports = useAdminList<StaffReport>('pos_reports')
  const [from, setFrom] = useState<'visitors' | 'staff'>('visitors')
  const logout = useChange()

  const newMessages = messages.rows.filter(isNew).length
  const newReports = reports.rows.filter(r => r.status === 'new').length
  const waiting = newMessages + newReports
  const inbox = from === 'staff' ? reports : messages

  function go(next: Tab) {
    // a form is open (PC only, the phone hides the tabs): back() asks first when something is not saved
    if (formOpen) { window.history.back(); return }
    setTab(next)
    window.scrollTo(0, 0)
  }

  async function onLogout() {
    const ok = await logout.run(async () => {
      const res = await fetch('/api/admin/logout', { method: 'POST' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    })
    if (ok) window.location.href = '/admin/login'
    else setMenu(true)
  }

  const header = (
    <header className={s.top}>
      <h1>{TABS.find(t => t.key === tab)!.label}</h1>
      <div className={s.topButtons}>
        {tab === 'messages' && <button className={s.mini} disabled={inbox.state === 'loading'} onClick={() => void inbox.reload()}>{inbox.state === 'loading' ? 'กำลังโหลด…' : 'โหลดใหม่'}</button>}
        <button className={`${s.mini} ${s.onPhone}`} onClick={() => setMenu(true)}>เมนู</button>
      </div>
    </header>
  )

  return (
    <div className={`${s.app} ${formOpen ? s.formOpen : ''}`}>
      <nav className={s.nav} aria-label="ส่วนของหน้าจัดการเว็บ">
        <div className={s.brand}><b>จัดการเว็บ</b><span>Alan Coffee & Travel</span></div>
        {TABS.map(t => (
          <button key={t.key} aria-current={t.key === tab ? 'page' : undefined} onClick={() => go(t.key)}>
            <svg viewBox="0 0 24 24" aria-hidden>{t.icon}</svg>
            <span>{t.label}</span>
            {t.key === 'messages' && waiting > 0 && <span className={s.badge}><span className={s.sr}>ใหม่ </span>{waiting}</span>}
          </button>
        ))}
        <div className={s.navEnd}>
          <a href="/" target="_blank">ดูหน้าเว็บ</a>
          <button onClick={() => setMenu(true)}>ออกจากระบบ</button>
        </div>
      </nav>
      <main className={s.main}>
        {tab === 'places' && <PlacesTab list={places} header={header} onForm={setFormOpen} />}
        {tab === 'guides' && <GuidesTab list={guides} places={places} header={header} onForm={setFormOpen} />}
        {tab === 'trips' && <TripsTab list={trips} guides={guides.rows} header={header} />}
        {tab === 'messages' && (() => {
          const top = <>
            {header}
            <div className={s.inboxes}>
              <Chips picked={[from]} onPick={setFrom} options={[
                { key: 'visitors', label: `จากลูกค้า${newMessages ? ` ${newMessages}` : ''}` }, { key: 'staff', label: `ปัญหา POS${newReports ? ` ${newReports}` : ''}` },
              ]} />
            </div>
          </>
          return from === 'staff'
            ? <ReportsList list={reports} header={top} />
            : <MessagesTab list={messages} places={places} guides={guides} trips={trips} header={top} />
        })()}
        {tab === 'stats' && <StatsTab header={header} />}
        {tab === 'settings' && <SettingsTab header={header} onForm={setFormOpen} />}
      </main>
      {menu && (
        <Sheet title="เมนู" onClose={() => setMenu(false)}>
          {logout.error ? <ErrorBox title="ยังไม่ได้ออกจากระบบ" error={logout.error} /> : null}
          <a className={`${s.bt} ${s.big}`} href="/" target="_blank">ดูหน้าเว็บ</a>
          <button className={`${s.bt} ${s.big}`} disabled={logout.busy} onClick={() => void onLogout()}>ออกจากระบบ</button>
          <button className={`${s.bt} ${s.big}`} onClick={() => setMenu(false)}>ปิดเมนู</button>
        </Sheet>
      )}
    </div>
  )
}
