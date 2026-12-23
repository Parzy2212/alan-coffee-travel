'use client'
import { useState, type ReactNode } from 'react'
import { PROVINCE_TH } from '@/lib/lao-districts'
import { adminDb, type AdminList } from './api'
import type { Guide, Trip } from './types'
import { Box, ErrorBox, Field, ListState, Toggle, useChange } from './ui'
import s from './admin.module.css'

const STATUS_TH: Record<string, string> = { active: 'แสดงบนเว็บ', draft: 'ฉบับร่าง', inactive: 'ปิดไว้' }

export function TripsTab({ list, guides, header }: { list: AdminList<Trip>; guides: Guide[]; header: ReactNode }) {
  const [notice, setNotice] = useState('')
  const change = useChange()

  async function set(t: Trip, data: Partial<Trip>, text: string) {
    setNotice('')
    const ok = await change.run(async () => { await adminDb({ table: 'experiences', action: 'update', id: t.id, data }) })
    if (!ok) return
    list.patch(t.id, data)
    setNotice(`${t.title_en ?? 'ทริป'}: ${text}`)
  }

  return (
    <>
      {header}
      <div className={s.body}>
        <p className={`${s.sm} ${s.mu}`}>ที่นี่ใช้เลือกว่าจะแสดงทริปไหนบนเว็บ</p>
        <div className={s.stick} aria-live="polite">
          {notice && <Box kind="ok" title="บันทึกแล้ว"><p className={s.sm}>{notice}</p></Box>}
          {change.error ? <ErrorBox title="ยังไม่ได้บันทึก" error={change.error} /> : null}
        </div>
        <ListState list={list} what="ทริป" empty="ยังไม่มีทริป" />
        <div className={s.cards}>
          {list.rows.map(t => {
            const status = t.status ?? 'draft'
            return (
              <article key={t.id} className={s.card}>
                <b className={s.name}>{t.title_en ?? 'ยังไม่มีชื่อ'}</b>
                <div className={`${s.sm} ${s.mu}`}>{[guides.find(g => g.id === t.guide_id)?.name, PROVINCE_TH[t.region ?? ''] ?? t.region].filter(Boolean).join(' · ')}</div>
                {t.price_per_person_lak != null && <div className={s.gold}>{Number(t.price_per_person_lak).toLocaleString('en-US')} กีบ ต่อคน</div>}
                <div className={`${s.sm} ${s.mu}`}>{[t.category, t.review_count ? `คะแนน ${t.rating_avg ?? '-'} จาก ${t.review_count} รีวิว` : 'ยังไม่มีรีวิว'].filter(Boolean).join(' · ')}</div>
                <div className={s.rule}>
                  <Field label="สถานะ">
                    <select className={s.in} value={status} disabled={change.busy} onChange={e => void set(t, { status: e.target.value }, STATUS_TH[e.target.value])}>
                      {!STATUS_TH[status] && <option value={status}>{status}</option>}
                      {Object.entries(STATUS_TH).map(([k, th]) => <option key={k} value={k}>{th}</option>)}
                    </select>
                  </Field>
                  <Toggle label="ทริปแนะนำ" on={!!t.featured} disabled={change.busy} onChange={on => void set(t, { featured: on }, on ? 'เป็นทริปแนะนำแล้ว' : 'ไม่เป็นทริปแนะนำแล้ว')} />
                </div>
                {status === 'active' && t.slug
                  ? <a className={s.bt} href={`/experiences/${t.slug}`} target="_blank">ดูหน้าเว็บ</a>
                  : <button className={`${s.bt} ${s.full}`} disabled>ดูหน้าเว็บ</button>}
              </article>
            )
          })}
        </div>
      </div>
    </>
  )
}
