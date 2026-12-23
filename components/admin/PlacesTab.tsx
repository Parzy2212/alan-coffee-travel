'use client'
import { useState } from 'react'
import { PROVINCE_TH, districtTh, provinceOf } from '@/lib/lao-districts'
import { adminDb, type AdminList } from './api'
import type { Place } from './types'
import { PlaceForm } from './PlaceForm'
import { Box, Chips, ErrorBox, ListState, Sheet, useChange } from './ui'
import s from './admin.module.css'

type Filter = 'all' | 'live' | 'draft'
const isLive = (p: Place) => p.status === 'active'
const hasPoint = (p: Place) => p.location_lat != null && p.location_lng != null

function where(p: Place): string {
  const province = p.region && PROVINCE_TH[p.region] ? p.region : provinceOf(p.district ?? '')
  return [PROVINCE_TH[province] ?? p.region, p.district && districtTh(province, p.district)].filter(Boolean).join(' · ')
}

export function PlacesTab({ list, header, onForm }: { list: AdminList<Place>; header: React.ReactNode; onForm: (open: boolean) => void }) {
  const [editing, setEditing] = useState<Place | 'new' | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(null)
  const [publishing, setPublishing] = useState<Place | null>(null)
  const change = useChange()

  const open = (p: Place | 'new') => { setNotice(null); setEditing(p); onForm(true); window.scrollTo(0, 0) }
  const close = () => { setEditing(null); onForm(false); window.scrollTo(0, 0) }

  if (editing) return (
    <PlaceForm place={editing === 'new' ? null : editing} list={list} onClose={close}
      onDone={(title, text) => { setNotice({ title, text }); void list.reload() }} />
  )

  const live = list.rows.filter(isLive).length
  const shown = list.rows
    .filter(p => filter === 'all' || (filter === 'live') === isLive(p))
    .filter(p => `${p.title_en} ${where(p)}`.toLowerCase().includes(search.trim().toLowerCase()))

  async function publish(p: Place) {
    setPublishing(null)
    const ok = await change.run(async () => { await adminDb({ table: 'destinations', action: 'update', id: p.id, data: { status: 'active' } }) })
    if (!ok) return
    list.patch(p.id, { status: 'active' })
    setNotice({ title: 'นำขึ้นเว็บแล้ว', text: `${p.title_en} แสดงบนเว็บแล้ว` })
  }

  return (
    <>
      {header}
      <div className={s.body}>
        {notice && <Box kind="ok" title={notice.title}><p className={s.sm}>{notice.text}</p></Box>}
        <button className={`${s.bt} ${s.big} ${s.pr} ${s.add}`} onClick={() => open('new')}>เพิ่มสถานที่</button>
        <div className={s.tools}>
          <input className={s.in} type="search" aria-label="ค้นหาชื่อสถานที่" placeholder="ค้นหาชื่อสถานที่" value={search} onChange={e => setSearch(e.target.value)} />
          <Chips<Filter> picked={[filter]} onPick={setFilter} options={[
            { key: 'all', label: `ทั้งหมด ${list.rows.length}` }, { key: 'live', label: `บนเว็บ ${live}` }, { key: 'draft', label: `ฉบับร่าง ${list.rows.length - live}` },
          ]} />
        </div>
        <div className={s.stick}>{change.error ? <ErrorBox title="ยังไม่ได้นำขึ้นเว็บ" error={change.error} /> : null}</div>
        <ListState list={list} what="สถานที่" empty="ยังไม่มีสถานที่ กด “เพิ่มสถานที่” เพื่อเริ่ม" />
        {list.rows.length > 0 && !shown.length && <p className={s.empty}>ไม่พบสถานที่ที่ตรงกับที่ค้นหา</p>}
        <div className={s.places}>
          {shown.map(p => (
            <article key={p.id} className={s.place}>
              {p.image_urls?.[0] ? <img className={s.thumb} src={p.image_urls[0]} alt="" loading="lazy" /> : <span className={`${s.thumb} ${s.noPic}`}>ไม่มีรูป</span>}
              <div className={s.placeText}><b>{p.title_en}</b><span className={s.mu}>{where(p)}</span></div>
              <div className={s.placeState}>
                <span className={`${s.st} ${isLive(p) ? s.okText : s.mu}`}>{isLive(p) ? 'แสดงบนเว็บ' : 'ฉบับร่าง'}</span>
                {p.assessment_status === 'assessed' && <span className={`${s.sm} ${s.gold}`}>★ ประเมินแล้ว</span>}
                {!hasPoint(p) && <span className={`${s.sm} ${s.waText}`}>ยังไม่มีตำแหน่งบนแผนที่</span>}
              </div>
              <div className={s.placeButtons}>
                <button className={s.bt} onClick={() => open(p)}>แก้ไข</button>
                {isLive(p)
                  ? <a className={s.bt} href={`/destinations/${p.slug}`} target="_blank">ดูหน้าเว็บ</a>
                  : <button className={s.bt} disabled={change.busy} onClick={() => setPublishing(p)}>นำขึ้นเว็บ</button>}
              </div>
            </article>
          ))}
        </div>
      </div>
      {publishing && (
        <Sheet title={`นำ ${publishing.title_en} ขึ้นเว็บไหม`} onClose={() => setPublishing(null)}>
          <p className={hasPoint(publishing) ? s.mu : s.waText}>{hasPoint(publishing) ? 'ทุกคนจะเห็นสถานที่นี้บนเว็บทันที' : 'สถานที่นี้ยังไม่มีตำแหน่งบนแผนที่ คนที่เข้าเว็บจะไม่เห็นหมุด'}</p>
          <button className={`${s.bt} ${s.big} ${s.pr}`} onClick={() => void publish(publishing)}>นำขึ้นเว็บ</button>
          <button className={`${s.bt} ${s.big}`} onClick={() => setPublishing(null)}>ยกเลิก</button>
        </Sheet>
      )}
    </>
  )
}
