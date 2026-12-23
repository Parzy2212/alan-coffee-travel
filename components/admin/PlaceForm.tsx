'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PROVINCES, PROVINCE_DISTRICTS, PROVINCE_TH, provinceOf } from '@/lib/lao-districts'
import { adminDb, changedColumns, insertOnce, pictureExt, uploadPicture, type AdminList } from './api'
import type { Place } from './types'
import { LocationField, type LatLng } from './LocationField'
import { Box, ErrorBox, Field, Fold, FormFrame, Sheet, Toggle, useBackCloses, useChange } from './ui'
import s from './admin.module.css'

const RATINGS = [
  { key: 'rating_experience', label: 'ประสบการณ์', levels: ['ธรรมดา ไม่มีอะไรเด่น', 'น่าสนใจเล็กน้อย', 'น่าจดจำ คุ้มที่จะไป', 'โดดเด่น น่าประทับใจมาก', 'พิเศษสุด ครั้งหนึ่งในชีวิต'] },
  { key: 'rating_accessibility', label: 'เดินทางสะดวก', levels: ['ต้องเดินป่าหลายวันหรือใช้รถเฉพาะทาง', 'ยาก ต้องใช้รถ 4x4 และออกแรงมาก', 'ปานกลาง ใช้รถทั่วไป เดินเล็กน้อย', 'ง่าย ถนนดี เดินไม่ไกล', 'ง่ายมาก ถนนลาดยาง ไปได้ทุกคน'] },
  { key: 'rating_authenticity', label: 'ความเป็นท้องถิ่น', levels: ['เป็นแหล่งท่องเที่ยวเชิงพาณิชย์เต็มตัว', 'มีความเป็นท้องถิ่นบ้าง นักท่องเที่ยวปะปน', 'เป็นท้องถิ่นส่วนใหญ่ นักท่องเที่ยวไม่มาก', 'เป็นท้องถิ่นมาก นักท่องเที่ยวน้อย', 'บริสุทธิ์ ยังไม่มีใครค้นพบ'] },
  { key: 'rating_tranquility', label: 'ความเงียบสงบ', levels: ['คนแน่นและเสียงดังตลอด', 'คนเยอะบางช่วง มีเวลาเงียบบ้าง', 'สงบเป็นส่วนใหญ่', 'เงียบมาก คนมาน้อย', 'เงียบสนิท เป็นธรรมชาติแท้'] },
  { key: 'rating_traveler_value', label: 'ความคุ้มค่า', levels: ['ไม่คุ้ม แพงเกินไป', 'คุ้มน้อยกว่าที่ควร', 'พอดี สมราคา', 'คุ้มค่ามาก', 'คุ้มสุด ๆ ไม่ว่าราคาเท่าไร'] },
] as const
type RatingKey = (typeof RATINGS)[number]['key']

type Picture = { url: string } | { file: File; preview: string }
const srcOf = (p: Picture) => 'url' in p ? p.url : p.preview

const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function startValues(p: Place | null) {
  const region = p?.region ?? ''
  return {
    title_en: p?.title_en ?? '',
    slug: p?.slug ?? '',
    excerpt_en: p?.excerpt_en ?? '',
    region,
    province: PROVINCE_TH[region] ? region : provinceOf(p?.district ?? ''),
    district: p?.district ?? '',
    transport_price: p?.transport_price ?? '',
    has_guide: p?.has_guide ?? false,
    status: p?.status ?? 'active',
    assessed: p?.assessment_status === 'assessed',
    ratings: Object.fromEntries(RATINGS.map(r => [r.key, p?.[r.key] ?? null])) as Record<RatingKey, number | null>,
    point: { lat: p?.location_lat?.toString() ?? '', lng: p?.location_lng?.toString() ?? '' } as LatLng,
  }
}

type Values = ReturnType<typeof startValues>
const cleanSlug = (slug: string) => slug.replace(/^-+|-+$/g, '')
const RATING_KEYS = RATINGS.map(r => r.key)

function toColumns(form: Values, image_urls: string[]) {
  return {
    title_en: form.title_en.trim(), slug: cleanSlug(form.slug), excerpt_en: form.excerpt_en,
    region: form.region || form.province, district: form.district,
    location_lat: form.point.lat.trim() ? Number(form.point.lat) : null,
    location_lng: form.point.lng.trim() ? Number(form.point.lng) : null,
    transport_price: form.transport_price, has_guide: form.has_guide, status: form.status,
    assessment_status: form.assessed ? 'assessed' : 'not_assessed',
    // the cards on the website show stars whenever there are numbers, assessed or not
    ...Object.fromEntries(RATING_KEYS.map(k => [k, form.assessed ? form.ratings[k] : null])) as Record<RatingKey, number | null>,
    image_urls,
  }
}
type Columns = ReturnType<typeof toColumns>
const TOGETHER: (keyof Columns)[][] = [['location_lat', 'location_lng'], ['region', 'district'], ['assessment_status', ...RATING_KEYS]]

export function PlaceForm({ place, list, onClose, onDone }: { place: Place | null; list: AdminList<Place>; onClose: () => void; onDone: (title: string, text: string) => void }) {
  const [start] = useState(() => startValues(place))
  const [newId] = useState(() => crypto.randomUUID())
  const tried = useRef(new Set<keyof Columns>())
  const [form, setForm] = useState(start)
  const [pictures, setPictures] = useState<Picture[]>(() => (place?.image_urls ?? []).map(url => ({ url })))
  const [slugOpen, setSlugOpen] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [blocked, setBlocked] = useState<string | null>(null)
  const [missing, setMissing] = useState('')
  const save = useChange()
  const remove = useChange()

  const pictureKey = pictures.map(srcOf).join('\n')
  const dirty = JSON.stringify(form) !== JSON.stringify(start) || pictureKey !== (place?.image_urls ?? []).join('\n')
  const back = useBackCloses(dirty, save.busy || remove.busy, () => {
    if (save.error || remove.error) void list.reload() // a change can be saved although its answer got lost
    onClose()
  })
  const set = (change: Partial<typeof form>) => { setMissing(''); setForm(f => ({ ...f, ...change })) }
  const setPoint = useCallback((point: LatLng) => setForm(f => ({ ...f, point })), [])

  const previews = useRef<string[]>([])
  useEffect(() => () => previews.current.forEach(u => URL.revokeObjectURL(u)), [])

  function addPictures(files: File[]) {
    const added = files.map(file => ({ file, preview: URL.createObjectURL(file) }))
    previews.current.push(...added.map(a => a.preview))
    setPictures(p => [...p, ...added])
  }

  async function onSave() {
    const slug = cleanSlug(form.slug)
    const problem = !form.title_en.trim() ? 'ใส่ชื่อสถานที่ก่อน'
      : !slug ? 'ชื่อต้องมีตัวอักษรภาษาอังกฤษ เพราะใช้ทำที่อยู่หน้าเว็บ' : ''
    setMissing(problem)
    if (problem) { window.scrollTo(0, 0); return }
    const ok = await save.run(async () => {
      const urls: string[] = []
      for (const [i, p] of pictures.entries()) {
        if ('url' in p) { urls.push(p.url); continue }
        const url = await uploadPicture('destination-images', `${slug}/${Date.now()}-${i}.${pictureExt(p.file)}`, p.file)
        urls.push(url)
        // remembered at once, so trying again after a failure does not upload it twice
        setPictures(all => all.map(x => x === p ? { url } : x))
      }
      const columns = toColumns(form, urls)
      if (!place) { await insertOnce('destinations', newId, columns); return }
      const data = changedColumns({ ...toColumns(start, place.image_urls ?? []), ...start.ratings }, columns, TOGETHER, tried.current)
      if (!Object.keys(data).length) return
      await adminDb({ table: 'destinations', action: 'update', id: place.id, data })
      list.patch(place.id, data)
    })
    if (!ok) return
    onDone('บันทึกแล้ว', `${form.title_en.trim()} ${form.status === 'active' ? 'แสดงบนเว็บแล้ว' : 'เก็บเป็นฉบับร่าง ยังไม่แสดงบนเว็บ'}`)
    back.leave()
  }

  async function finish(change: () => Promise<unknown>, title: string, text: string) {
    if (!await remove.run(async () => { await change() })) return
    onDone(title, text)
    back.leave()
  }

  const districts = PROVINCE_DISTRICTS[form.province] ?? []
  const rated = RATINGS.filter(r => form.ratings[r.key]).length
  const shown = viewing === null ? null : pictures[viewing]

  return (
    <FormFrame title={place ? 'แก้ไขสถานที่' : 'เพิ่มสถานที่'} name={place?.title_en} list="สถานที่" onCancel={back.cancel} onSave={() => void onSave()} saving={save.busy} blocked={blocked} error={save.error}>
      <div className={s.formCols}>
        <div className={s.left}>
          {missing && <Box kind="er" title={missing} />}
          <Field label="ชื่อสถานที่ (ภาษาอังกฤษ)">
            <input className={s.in} value={form.title_en} onChange={e => set({ title_en: e.target.value, ...(!place && !slugOpen ? { slug: slugOf(e.target.value) } : {}) })} />
          </Field>
          <Field label="คำอธิบายสั้น (ภาษาอังกฤษ)">
            <textarea className={s.in} rows={3} value={form.excerpt_en} onChange={e => set({ excerpt_en: e.target.value })} />
          </Field>
          <div className={s.two}>
            <Field label="จังหวัด">
              <select className={s.in} value={form.province} onChange={e => set({ province: e.target.value, region: e.target.value, district: '' })}>
                <option value="">เลือกจังหวัด</option>
                {PROVINCES.map(p => <option key={p} value={p}>{PROVINCE_TH[p]} ({p})</option>)}
              </select>
            </Field>
            <Field label="เมือง">
              <select className={s.in} value={form.district} disabled={!districts.length} onChange={e => set({ district: e.target.value })}>
                <option value="">เลือกเมือง</option>
                {districts.map(d => <option key={d.slug} value={d.slug}>{d.th} ({d.name})</option>)}
              </select>
            </Field>
          </div>
        </div>

        <div className={s.right}>
          <LocationField value={form.point} saved={start.point} onChange={setPoint} onBlock={setBlocked} />
        </div>

        <div className={s.left}>
          <section>
            <h2>รูป</h2>
            <div className={s.pictures}>
              {pictures.map((p, i) => (
                <button key={srcOf(p)} type="button" className={s.picture} aria-label={`รูปที่ ${i + 1} แตะเพื่อดูหรือลบ`} onClick={() => setViewing(i)}><img src={srcOf(p)} alt="" /></button>
              ))}
              <label className={`${s.picture} ${s.addPicture}`}>
                เพิ่มรูป
                <input type="file" multiple accept="image/*" className={s.hiddenFile} onChange={e => { addPictures(Array.from(e.target.files ?? [])); e.target.value = '' }} />
              </label>
            </div>
            <p className={s.hint}>แตะที่รูปเพื่อดูหรือลบ · รูปแรกเป็นรูปปก</p>
          </section>
          <section>
            <h2>ให้คนเห็นบนเว็บไหม</h2>
            <div className={s.seg}>
              <button type="button" aria-pressed={form.status === 'active'} onClick={() => set({ status: 'active' })}>แสดงบนเว็บ</button>
              <button type="button" aria-pressed={form.status !== 'active'} onClick={() => set({ status: 'draft' })}>เก็บเป็นฉบับร่าง</button>
            </div>
          </section>
        </div>

        <div className={s.right}>
          <Fold title="รายละเอียดเพิ่มเติม" summary="ค่ารถ ไกด์ และที่อยู่หน้าเว็บ">
            <Field label="ค่ารถ"><input className={s.in} placeholder="เช่น 50,000 LAK" value={form.transport_price} onChange={e => set({ transport_price: e.target.value })} /></Field>
            <Toggle label="มีไกด์พาไป" on={form.has_guide} onChange={has_guide => set({ has_guide })} />
            <Field label="ที่อยู่หน้าเว็บ" hint={place ? 'แก้ชื่อแล้วที่อยู่จะไม่เปลี่ยน ลิงก์ที่เคยแชร์จึงใช้ได้เหมือนเดิม ถ้าแก้ที่อยู่เอง ลิงก์เก่าจะเปิดไม่ได้' : 'ตั้งให้เองจากชื่อภาษาอังกฤษ'}>
              {slugOpen
                ? <input className={s.in} autoCapitalize="none" value={form.slug} onChange={e => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
                : <output className={s.in}>/destinations/{form.slug}</output>}
            </Field>
            {!slugOpen && <button type="button" className={s.bt} onClick={() => setSlugOpen(true)}>แก้ที่อยู่หน้าเว็บ</button>}
          </Fold>
          <Fold title="คะแนนจาก Alan" summary={!form.assessed ? 'ยังไม่ได้ประเมิน' : rated === RATINGS.length ? 'ให้ครบแล้ว 5 ด้าน' : `ให้แล้ว ${rated} จาก 5 ด้าน`}>
            <Toggle label="ประเมินแล้ว" hint={!form.assessed && rated ? 'ถ้าบันทึกตอนนี้ คะแนนเดิมจะถูกลบ' : 'ปิดไว้ถ้ายังไม่ได้ไปดูที่จริง'} on={form.assessed} onChange={assessed => set({ assessed })} />
            {form.assessed && RATINGS.map(r => {
              const value = form.ratings[r.key]
              return (
                <div key={r.key} className={s.rating} role="group" aria-label={r.label}>
                  <div className={s.spread}><b>{r.label}</b><span className={s.hint}>{value ? `${value} / 5` : 'ยังไม่ให้คะแนน'}</span></div>
                  <div className={s.stars}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <button key={n} type="button" aria-label={`${n} คะแนน`} aria-pressed={value === n} className={value && n <= value ? s.starOn : ''}
                        onClick={() => set({ ratings: { ...form.ratings, [r.key]: value === n ? null : n } })}>★</button>
                    ))}
                  </div>
                  {value ? <span className={s.hint}>{r.levels[value - 1]}</span> : null}
                </div>
              )
            })}
          </Fold>
          {place && <button type="button" className={`${s.bt} ${s.dg}`} onClick={() => setDeleting(true)}>ลบสถานที่นี้</button>}
        </div>
      </div>

      {shown && (
        <Sheet title={`รูปที่ ${viewing! + 1}`} onClose={() => setViewing(null)}>
          <img className={s.bigPicture} src={srcOf(shown)} alt="" />
          <button type="button" className={`${s.bt} ${s.big} ${s.dg}`} onClick={() => { setPictures(all => all.filter(p => p !== shown)); setViewing(null) }}>ลบรูปนี้</button>
          <button type="button" className={`${s.bt} ${s.big}`} onClick={() => setViewing(null)}>ปิด</button>
        </Sheet>
      )}
      {deleting && place && (
        <Sheet title={`ลบ ${place.title_en} ถาวรใช่ไหม`} locked={remove.busy} onClose={() => setDeleting(false)}>
          <p className={s.mu}>ลบแล้วกู้คืนไม่ได้{place.status === 'active' ? ' ถ้าแค่ไม่อยากให้คนเห็น ให้เก็บเป็นฉบับร่างแทน' : ''}</p>
          {remove.error ? <ErrorBox title="ยังไม่ได้ลบ" error={remove.error} /> : null}
          {place.status === 'active' && (
            <button type="button" className={`${s.bt} ${s.big} ${s.pr}`} disabled={remove.busy}
              onClick={() => void finish(() => adminDb({ table: 'destinations', action: 'update', id: place.id, data: { status: 'draft' } }).then(() => list.patch(place.id, { status: 'draft' })), 'เก็บเป็นฉบับร่างแล้ว', `${place.title_en} ไม่แสดงบนเว็บแล้ว`)}>เก็บเป็นฉบับร่างแทน</button>
          )}
          <button type="button" className={`${s.bt} ${s.big} ${s.dg}`} disabled={remove.busy}
            onClick={() => void finish(() => adminDb({ table: 'destinations', action: 'delete', id: place.id }).then(() => list.drop(place.id)), 'ลบแล้ว', `ลบ ${place.title_en} แล้ว`)}>{remove.busy ? 'กำลังทำ…' : 'ลบถาวร'}</button>
          <button type="button" className={`${s.bt} ${s.big}`} disabled={remove.busy} onClick={() => setDeleting(false)}>ยกเลิก</button>
        </Sheet>
      )}
      {back.question}
    </FormFrame>
  )
}
