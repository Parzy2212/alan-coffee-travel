'use client'
import { useState, type ReactNode } from 'react'
import { PROVINCE_TH } from '@/lib/lao-districts'
import { adminDb, type AdminList } from './api'
import { guideVerified, guideVisible, type Guide, type Place } from './types'
import { GuideForm, LANGUAGE_TH } from './GuideForm'
import { Box, Chips, ErrorBox, ListState, Toggle, useChange } from './ui'
import s from './admin.module.css'

type Filter = 'all' | 'live' | 'hidden'

export function Avatar({ src, name }: { src: string | null; name: string }) {
  return src ? <img className={s.avatar} src={src} alt="" /> : <span className={s.avatar} aria-hidden>{name.trim().charAt(0) || '?'}</span>
}

export function GuidesTab({ list, places, header, onForm }: { list: AdminList<Guide>; places: AdminList<Place>; header: ReactNode; onForm: (open: boolean) => void }) {
  const [editing, setEditing] = useState<Guide | 'new' | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(null)
  const change = useChange()

  const open = (g: Guide | 'new') => { setNotice(null); setEditing(g); onForm(true); window.scrollTo(0, 0) }
  const close = () => { setEditing(null); onForm(false); window.scrollTo(0, 0) }

  if (editing) return (
    <GuideForm guide={editing === 'new' ? null : editing} list={list} places={places} onClose={close}
      onDone={(title, text) => { setNotice({ title, text }); void list.reload() }} />
  )

  async function set(g: Guide, data: Partial<Guide>, text: string) {
    setNotice(null)
    const ok = await change.run(async () => { await adminDb({ table: 'guides', action: 'update', id: g.id, data }) })
    if (!ok) return
    list.patch(g.id, data)
    setNotice({ title: 'บันทึกแล้ว', text: `${g.name}: ${text}` })
  }

  const live = list.rows.filter(guideVisible).length
  const shown = list.rows
    .filter(g => filter === 'all' || (filter === 'live') === guideVisible(g))
    .filter(g => g.name.toLowerCase().includes(search.trim().toLowerCase()))

  return (
    <>
      {header}
      <div className={s.body}>
        <button className={`${s.bt} ${s.big} ${s.pr} ${s.add}`} onClick={() => open('new')}>เพิ่มไกด์</button>
        <div className={s.tools}>
          <input className={s.in} type="search" aria-label="ค้นหาชื่อไกด์" placeholder="ค้นหาชื่อไกด์" value={search} onChange={e => setSearch(e.target.value)} />
          <Chips<Filter> picked={[filter]} onPick={setFilter} options={[
            { key: 'all', label: `ทั้งหมด ${list.rows.length}` }, { key: 'live', label: `บนเว็บ ${live}` }, { key: 'hidden', label: `ซ่อนอยู่ ${list.rows.length - live}` },
          ]} />
        </div>
        <div className={s.stick} aria-live="polite">
          {notice && <Box kind="ok" title={notice.title}><p className={s.sm}>{notice.text}</p></Box>}
          {change.error ? <ErrorBox title="ยังไม่ได้บันทึก" error={change.error} /> : null}
        </div>
        <ListState list={list} what="ไกด์" empty="ยังไม่มีไกด์ กด “เพิ่มไกด์” เพื่อเริ่ม" />
        {list.rows.length > 0 && !shown.length && <p className={s.empty}>ไม่พบไกด์ที่ตรงกับที่ค้นหา</p>}
        <div className={s.cards}>
          {shown.map(g => {
            const years = g.years_experience ?? g.experience_years
            const languages = g.languages_spoken ?? g.languages ?? []
            const visible = guideVisible(g)
            return (
              <article key={g.id} className={s.card}>
                <div className={s.row}>
                  <Avatar src={g.profile_photo_url ?? g.photo_url} name={g.name} />
                  <div className={s.f1}>
                    <b className={s.name}>{g.name}</b>
                    <div className={`${s.sm} ${s.mu}`}>{[PROVINCE_TH[g.province ?? ''] ?? g.province, years != null && `ประสบการณ์ ${years} ปี`].filter(Boolean).join(' · ')}</div>
                    <div className={`${s.sm} ${s.mu}`}>{languages.map(l => LANGUAGE_TH[l] ?? l).join(' ')}</div>
                    <div className={`${s.sm} ${s.gold}`}>{g.review_count ? `★ ${g.rating_avg ?? '-'} จาก ${g.review_count} รีวิว` : 'ยังไม่มีรีวิว'}</div>
                  </div>
                </div>
                <div className={s.rule}>
                  {/* both columns change together: the website reads one, its own filter also names the other */}
                  <Toggle label="แสดงบนเว็บ" on={visible} disabled={change.busy} onChange={on => void set(g, { active: on, status: on ? 'active' : 'inactive' }, on ? 'แสดงบนเว็บแล้ว' : 'ซ่อนจากเว็บแล้ว')} />
                  <Toggle label="ตรวจตัวตนแล้ว" on={guideVerified(g)} disabled={change.busy} onChange={on => void set(g, { verified: on, is_verified: on }, on ? 'ขึ้นป้ายผ่านการรับรองแล้ว' : 'เอาป้ายผ่านการรับรองออกแล้ว')} />
                  <Toggle label="ไกด์แนะนำ" on={!!g.featured} disabled={change.busy} onChange={on => void set(g, { featured: on }, on ? 'เป็นไกด์แนะนำแล้ว' : 'ไม่เป็นไกด์แนะนำแล้ว')} />
                </div>
                <div className={s.pairButtons}>
                  <button className={s.bt} onClick={() => open(g)}>แก้ไข</button>
                  {visible
                    ? <a className={s.bt} href={g.slug ? `/guides/${g.slug}` : '/guides'} target="_blank">ดูหน้าเว็บ</a>
                    : <button className={s.bt} disabled>ดูหน้าเว็บ</button>}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </>
  )
}
