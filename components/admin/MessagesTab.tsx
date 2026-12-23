'use client'
import { useState, type ReactNode } from 'react'
import { adminDb, type AdminList } from './api'
import type { Guide, Message, Place, Trip } from './types'
import { inquiryNumber } from '@/lib/inquiry'
import { Chips, ErrorBox, ListState, useChange } from './ui'
import s from './admin.module.css'

type Filter = 'new' | 'contacted' | 'closed' | 'guide' | 'all'
const PAGE = 1000 // the server sends the newest 1000
const STATUS_TH: Record<string, string> = { new: 'ใหม่', contacted: 'ติดต่อแล้ว', closed: 'ปิดแล้ว' }
export const isNew = (m: Message) => (m.status ?? 'new') === 'new'

export const day = (iso: string) => new Date(iso).toLocaleDateString('th-TH-u-ca-gregory', { day: 'numeric', month: 'short', year: 'numeric' })
export const time = (iso: string) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })

export function MessagesTab({ list, places, guides, trips, header }: {
  list: AdminList<Message>; places: AdminList<Place>; guides: AdminList<Guide>; trips: AdminList<Trip>; header: ReactNode
}) {
  const [filter, setFilter] = useState<Filter>('new')
  const change = useChange()

  const match = (m: Message, f: Filter) => f === 'all' || (f === 'guide' ? m.contact_via === 'guide_application' : (m.status ?? 'new') === f)
  const shown = list.rows.filter(m => match(m, filter))
  const news = list.rows.filter(isNew).length

  async function setStatus(m: Message, status: 'contacted' | 'closed') {
    const ok = await change.run(async () => { await adminDb({ table: 'inquiries', action: 'update', id: m.id, data: { status } }) })
    if (ok) list.patch(m.id, { status })
  }

  function about(m: Message): string {
    if (m.contact_via === 'guide_application') return 'สมัครเป็นไกด์'
    const nameIn = <T extends { id: string }>(from: AdminList<T>, id: string, what: string, name: (row: T) => string | null) => {
      const row = from.rows.find(r => r.id === id)
      return row ? name(row) ?? what : `${what} (${from.state === 'loading' ? 'กำลังโหลดชื่อ' : from.state === 'failed' ? 'โหลดชื่อไม่ได้' : 'ไม่พบในรายการ'})`
    }
    const names = [
      m.destination_id && nameIn(places, m.destination_id, 'สถานที่', p => p.title_en),
      m.experience_id && nameIn(trips, m.experience_id, 'ทริป', t => t.title_en),
      m.guide_id && nameIn(guides, m.guide_id, 'ไกด์', g => `ไกด์ ${g.name}`),
    ].filter(Boolean)
    return names.length ? `สนใจ: ${names.join(' · ')}` : 'ข้อความทั่วไป'
  }

  return (
    <>
      {header}
      <div className={s.body}>
        <Chips<Filter> picked={[filter]} onPick={setFilter} options={[
          { key: 'new', label: `ใหม่ ${news}` }, { key: 'contacted', label: 'ติดต่อแล้ว' }, { key: 'closed', label: 'ปิดแล้ว' }, { key: 'guide', label: 'สมัครไกด์' }, { key: 'all', label: 'ทั้งหมด' },
        ]} />
        <div className={s.stick}>{change.error ? <ErrorBox title="ยังไม่ได้เปลี่ยนสถานะ" error={change.error} /> : null}</div>
        <ListState list={list} what="ข้อความ" empty="ยังไม่มีข้อความจากลูกค้า" />
        {list.rows.length > 0 && !shown.length && <p className={s.empty}>ไม่มีข้อความในกลุ่มนี้</p>}
        {list.rows.length === PAGE && <p className={s.hint}>แสดงเฉพาะ {PAGE} ข้อความล่าสุด</p>}
        <div className={s.cards}>
          {shown.map(m => {
            const status = m.status ?? 'new'
            // a visitor only tapped a guide's contact button; nobody wrote anything
            const click = m.name === 'Direct Click' && m.message.startsWith('Contact click:')
            return (
              <article key={m.id} className={`${s.card} ${s.col}`}>
                <div className={s.spread}><b className={s.name}>{click ? 'มีคนกดปุ่มติดต่อไกด์' : m.name}</b>
                  <span className={`${s.st} ${status === 'new' ? s.waText : status === 'contacted' ? s.okText : s.mu}`}>{STATUS_TH[status] ?? status}</span></div>
                {!click && (
                  <div className={`${s.sm} ${s.mu}`}>
                    <div>{[m.country, m.group_size && `${m.group_size} คน`, m.preferred_date && `อยากไป ${day(m.preferred_date)}`].filter(Boolean).join(' · ')}</div>
                    {m.phone && <div className={s.wrap}>โทร <a href={`tel:${m.phone.replace(/[^\d+]/g, '')}`}>{m.phone}</a></div>}
                    <div className={s.wrap}>{m.email || (m.phone ? 'ไม่ได้ให้อีเมลไว้' : 'ไม่ได้ให้อีเมลไว้ ดูเบอร์โทรในข้อความ')}</div>
                  </div>
                )}
                <div className={`${s.sm} ${s.gold}`}>{about(m)}</div>
                <p className={s.message}>{click ? `ช่องทาง: ${m.contact_via ?? '-'}` : m.message}</p>
                <div className={`${s.sm} ${s.mu}`}>เลขที่ {inquiryNumber(m.id)} · ส่งเมื่อ {day(m.created_at)} เวลา {time(m.created_at)}</div>
                {status === 'closed' ? <button className={s.bt} disabled={change.busy} onClick={() => void setStatus(m, 'contacted')}>เปิดเรื่องอีกครั้ง</button> : (
                  <div className={s.pairButtons}>
                    {status === 'new' && m.email && <a className={`${s.bt} ${s.pr}`} href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent('Alan Coffee & Travel')}`}>ตอบทางอีเมล</a>}
                    {status === 'new' && <button className={s.bt} disabled={change.busy} onClick={() => void setStatus(m, 'contacted')}>ติดต่อแล้ว</button>}
                    <button className={s.bt} disabled={change.busy} onClick={() => void setStatus(m, 'closed')}>ปิดเรื่อง</button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </div>
    </>
  )
}
