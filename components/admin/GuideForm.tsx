'use client'
import { useEffect, useRef, useState } from 'react'
import { PROVINCES, PROVINCE_DISTRICTS, PROVINCE_TH, districtTh } from '@/lib/lao-districts'
import { adminDb, insertOnce, pictureExt, uploadPicture, type AdminList } from './api'
import { guideVerified, guideVisible, type Guide, type Place } from './types'
import { Avatar } from './GuidesTab'
import { Box, Chips, ErrorBox, Field, Fold, FormFrame, ListState, Sheet, Toggle, useBackCloses, useChange } from './ui'
import s from './admin.module.css'

// The English words are what the database stores and the website filters on.
export const LANGUAGE_TH: Record<string, string> = {
  English: 'อังกฤษ', Lao: 'ลาว', Thai: 'ไทย', French: 'ฝรั่งเศส', Chinese: 'จีน',
  Vietnamese: 'เวียดนาม', German: 'เยอรมัน', Russian: 'รัสเซีย', Japanese: 'ญี่ปุ่น', Korean: 'เกาหลี',
}
const SPECIALTY_TH: Record<string, string> = {
  Trekking: 'เดินป่า', Wildlife: 'สัตว์ป่า', 'Culture & History': 'วัฒนธรรมและประวัติศาสตร์', Photography: 'ถ่ายรูป', Fishing: 'ตกปลา',
  Kayaking: 'พายคายัค', 'Village Homestay': 'โฮมสเตย์ในหมู่บ้าน', 'Bird Watching': 'ดูนก', 'Motorbike Tours': 'ขี่มอเตอร์ไซค์เที่ยว', 'Coffee & Food': 'กาแฟและอาหาร',
}

const toggled = (all: string[], one: string) => all.includes(one) ? all.filter(x => x !== one) : [...all, one]
// known choices first, then anything older rows hold that is not on the list, so saving never drops it
const choices = (names: Record<string, string>, picked: string[]) =>
  [...new Set([...Object.keys(names), ...picked])].map(key => ({ key, label: names[key] ?? key }))

function startValues(g: Guide | null) {
  return {
    name: g?.name ?? '',
    bio: g?.bio_en ?? g?.bio ?? '',
    province: g?.province ?? '',
    years: (g?.years_experience ?? g?.experience_years)?.toString() ?? '',
    phone: g?.contact_phone ?? g?.phone ?? '',
    whatsapp: g?.contact_whatsapp ?? '',
    districts: g?.districts ?? [],
    languages: g?.languages_spoken ?? g?.languages ?? [],
    specialties: g?.specialties ?? [],
    facebook: g?.facebook ?? '',
    places: (g?.guide_destinations ?? []).map(d => d.destination_id),
    visible: g ? guideVisible(g) : true,
    verified: g ? guideVerified(g) : false,
    featured: g?.featured ?? false,
  }
}

export function GuideForm({ guide, list, places, onClose, onDone }: { guide: Guide | null; list: AdminList<Guide>; places: AdminList<Place>; onClose: () => void; onDone: (title: string, text: string) => void }) {
  const [start] = useState(() => startValues(guide))
  const [form, setForm] = useState(start)
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null)
  const [missing, setMissing] = useState('')
  const [deleting, setDeleting] = useState(false)
  const save = useChange()
  const remove = useChange()
  const [newId] = useState(() => crypto.randomUUID())
  const uploaded = useRef<{ file: File; url: string } | null>(null) // trying again does not upload the photo twice
  // What the database holds now. A save can fail halfway, so this is not always what the form started with.
  const stored = useRef<Record<keyof typeof start, unknown> | null>(guide ? start : null)

  const back = useBackCloses(!!photo || JSON.stringify(form) !== JSON.stringify(start), save.busy || remove.busy, onClose)
  const set = (change: Partial<typeof form>) => { setMissing(''); setForm(f => ({ ...f, ...change })) }

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.preview) }, [photo])

  async function photoUrl(): Promise<string> {
    if (!photo) return ''
    if (uploaded.current?.file === photo.file) return uploaded.current.url
    const name = form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guide'
    const url = await uploadPicture('guide-photos', `${name}-${Date.now()}.${pictureExt(photo.file)}`, photo.file)
    uploaded.current = { file: photo.file, url }
    return url
  }

  async function onSave() {
    const problem = !form.name.trim() ? 'ใส่ชื่อไกด์ก่อน' : form.years && !/^\d{1,2}$/.test(form.years) ? 'ประสบการณ์ (ปี) ต้องเป็นตัวเลข'
      : form.whatsapp !== start.whatsapp && form.whatsapp.trim() && !/^[1-9]\d{8,14}$/.test(form.whatsapp.replace(/[\s()+-]/g, '')) ? 'เบอร์ WhatsApp ต้องขึ้นต้นด้วยรหัสประเทศ เช่น 856 20 0000 0000' : ''
    setMissing(problem)
    if (problem) { window.scrollTo(0, 0); return }
    const ok = await save.run(async () => {
      const url = await photoUrl()
      const id = guide?.id ?? newId
      const changed = (key: keyof typeof form) => JSON.stringify(stored.current?.[key]) !== JSON.stringify(form[key])
      const bio = form.bio.trim() || null, phone = form.phone.trim() || null, years = form.years ? Number(form.years) : null
      // The website reads the newer column of each pair first and older code the other, so both get the value.
      // Only what was changed here is written: the two can differ, and an unrelated edit must not settle that.
      const data: Partial<Guide> = {
        ...(changed('name') && { name: form.name.trim() }),
        ...(changed('province') && { province: form.province }),
        ...(changed('districts') && { districts: form.districts }),
        ...(changed('specialties') && { specialties: form.specialties }),
        ...(changed('facebook') && { facebook: form.facebook.trim() }),
        ...(changed('whatsapp') && { contact_whatsapp: form.whatsapp.trim() || null }),
        ...(changed('bio') && { bio, bio_en: bio }),
        ...(changed('phone') && { phone, contact_phone: phone }),
        ...(changed('years') && { experience_years: years, years_experience: years }),
        ...(changed('languages') && { languages: form.languages, languages_spoken: form.languages }),
        ...(changed('verified') && { verified: form.verified, is_verified: form.verified }),
        ...(changed('visible') && { active: form.visible, status: form.visible ? 'active' : 'inactive' }),
        ...(changed('featured') && { featured: form.featured }),
        ...(url && { photo_url: url, profile_photo_url: url }),
      }
      if (!guide && !stored.current) await insertOnce('guides', id, data)
      else if (Object.keys(data).length) await adminDb({ table: 'guides', action: 'update', id, data })
      list.patch(id, data)
      stored.current = { ...form, places: stored.current?.places ?? [] }
      if (changed('places')) {
        stored.current.places = null // unknown until both steps are done
        await adminDb({ table: 'guide_destinations', action: 'delete_match', column: 'guide_id', value: id })
        await adminDb({ table: 'guide_destinations', action: 'insert_many', rows: form.places.map(destination_id => ({ guide_id: id, destination_id })) })
        stored.current.places = form.places
        list.patch(id, { guide_destinations: form.places.map(destination_id => ({ destination_id })) })
      }
    })
    if (!ok) return
    onDone('บันทึกแล้ว', `${form.name.trim()} ${form.visible ? 'แสดงบนเว็บแล้ว' : 'ซ่อนอยู่ ยังไม่แสดงบนเว็บ'}`)
    back.leave()
  }

  async function finish(change: () => Promise<unknown>, title: string, text: string) {
    if (!await remove.run(async () => { await change() })) return
    onDone(title, text)
    back.leave()
  }

  const districts = Object.fromEntries((PROVINCE_DISTRICTS[form.province] ?? []).map(d => [d.slug, d.th]))
  const names = (keys: string[], th: Record<string, string>) => keys.map(k => th[k] ?? k).join(' ') || 'ยังไม่ได้เลือก'

  return (
    <FormFrame title={guide ? 'แก้ไขไกด์' : 'เพิ่มไกด์'} name={guide?.name} list="ไกด์" onCancel={back.cancel} onSave={() => void onSave()} saving={save.busy} blocked={null} error={save.error}>
      <div className={s.formCols}>
        <div className={s.left}>
          {missing && <Box kind="er" title={missing} />}
          <div className={s.row}>
            <Avatar src={photo?.preview ?? guide?.profile_photo_url ?? guide?.photo_url ?? null} name={form.name} />
            <label className={`${s.bt} ${s.fileBt}`}>เปลี่ยนรูป
              <input type="file" accept="image/*" className={s.hiddenFile} onChange={e => { const file = e.target.files?.[0]; if (file) setPhoto({ file, preview: URL.createObjectURL(file) }); e.target.value = '' }} />
            </label>
          </div>
          <Field label="ชื่อ-นามสกุล"><input className={s.in} value={form.name} onChange={e => set({ name: e.target.value })} /></Field>
          <Field label="แนะนำตัว (ภาษาอังกฤษ)"><textarea className={s.in} rows={4} value={form.bio} onChange={e => set({ bio: e.target.value })} /></Field>
          <div className={s.two}>
            <Field label="จังหวัดหลัก">
              <select className={s.in} value={form.province} onChange={e => set({ province: e.target.value, districts: [] })}>
                <option value="">เลือกจังหวัด</option>
                {form.province && !PROVINCE_TH[form.province] && <option value={form.province}>{form.province}</option>}
                {PROVINCES.map(p => <option key={p} value={p}>{PROVINCE_TH[p]} ({p})</option>)}
              </select>
            </Field>
            <Field label="ประสบการณ์ (ปี)"><input className={s.in} inputMode="numeric" value={form.years} onChange={e => set({ years: e.target.value.trim() })} /></Field>
          </div>
          <Field label="เบอร์โทร"><input className={s.in} type="tel" value={form.phone} onChange={e => set({ phone: e.target.value })} /></Field>
          <Field label="WhatsApp" hint="ใส่รหัสประเทศนำหน้า เช่น 856 20 0000 0000 ถ้าเว้นว่าง เว็บจะไม่มีปุ่ม WhatsApp">
            <input className={s.in} type="tel" value={form.whatsapp} onChange={e => set({ whatsapp: e.target.value })} />
          </Field>
        </div>
        <div className={s.right}>
          <Fold title="เมืองที่ดูแล" summary={form.districts.map(d => districtTh(form.province, d)).join(' ') || 'ยังไม่ได้เลือก'}>
            {form.province ? <Chips options={choices(districts, form.districts)} picked={form.districts} onPick={k => set({ districts: toggled(form.districts, k) })} /> : <p className={s.hint}>เลือกจังหวัดหลักก่อน</p>}
          </Fold>
          <Fold title="ภาษา" summary={names(form.languages, LANGUAGE_TH)}>
            <Chips options={choices(LANGUAGE_TH, form.languages)} picked={form.languages} onPick={k => set({ languages: toggled(form.languages, k) })} />
          </Fold>
          <Fold title="ความถนัด" summary={names(form.specialties, SPECIALTY_TH)}>
            <Chips options={choices(SPECIALTY_TH, form.specialties)} picked={form.specialties} onPick={k => set({ specialties: toggled(form.specialties, k) })} />
          </Fold>
          <Fold title="สถานที่ที่พาไป" summary={form.places.length ? `เลือกไว้ ${form.places.length} แห่ง` : 'ยังไม่ได้เลือก'}>
            <ListState list={places} what="สถานที่" empty="ยังไม่มีสถานที่ให้เลือก" />
            <Chips options={places.rows.map(p => ({ key: p.id, label: p.title_en }))} picked={form.places} onPick={k => set({ places: toggled(form.places, k) })} />
          </Fold>
          <Fold title="Facebook" summary={form.facebook || 'ยังไม่ได้ใส่'}>
            <Field label="ลิงก์ Facebook"><input className={s.in} autoCapitalize="none" value={form.facebook} onChange={e => set({ facebook: e.target.value })} /></Field>
          </Fold>
          <div className={s.card}>
            <Toggle label="แสดงบนเว็บ" on={form.visible} onChange={visible => set({ visible })} />
            <Toggle label="ตรวจตัวตนแล้ว" on={form.verified} onChange={verified => set({ verified })} />
            <Toggle label="ไกด์แนะนำ" on={form.featured} onChange={featured => set({ featured })} />
          </div>
          {guide && <button type="button" className={`${s.bt} ${s.dg}`} onClick={() => setDeleting(true)}>ลบไกด์คนนี้</button>}
        </div>
      </div>
      {deleting && guide && (
        <Sheet title={`ลบ ${guide.name} ถาวรใช่ไหม`} locked={remove.busy} onClose={() => setDeleting(false)}>
          <p className={s.mu}>ลบแล้วกู้คืนไม่ได้ รีวิวของไกด์คนนี้จะหายไปด้วย{guideVisible(guide) ? ' ถ้าแค่ไม่อยากให้คนเห็น ให้ซ่อนจากเว็บแทน' : ''}</p>
          {remove.error ? <ErrorBox title="ยังไม่ได้ลบ" error={remove.error} /> : null}
          {guideVisible(guide) && (
            <button type="button" className={`${s.bt} ${s.big} ${s.pr}`} disabled={remove.busy}
              onClick={() => void finish(() => adminDb({ table: 'guides', action: 'update', id: guide.id, data: { active: false, status: 'inactive' } }).then(() => list.patch(guide.id, { active: false, status: 'inactive' })), 'ซ่อนแล้ว', `${guide.name} ไม่แสดงบนเว็บแล้ว`)}>ซ่อนจากเว็บแทน</button>
          )}
          <button type="button" className={`${s.bt} ${s.big} ${s.dg}`} disabled={remove.busy}
            onClick={() => void finish(() => adminDb({ table: 'guides', action: 'delete', id: guide.id }).then(() => list.drop(guide.id)), 'ลบแล้ว', `ลบ ${guide.name} แล้ว`)}>{remove.busy ? 'กำลังทำ…' : 'ลบถาวร'}</button>
          <button type="button" className={`${s.bt} ${s.big}`} disabled={remove.busy} onClick={() => setDeleting(false)}>ยกเลิก</button>
        </Sheet>
      )}
      {back.question}
    </FormFrame>
  )
}
