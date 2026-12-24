'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { airbnbUrl } from '@/lib/airbnb'
import { adminDb, uploadPicture } from './api'
import { Box, ErrorBox, Field, FormFrame, Sheet, useBackCloses, useChange } from './ui'
import s from './admin.module.css'

const PICTURES = [
  { key: 'hero_image_url', file: 'hero', title: 'รูปใหญ่หน้าแรก', hint: 'ใช้รูปแนวนอน กว้างอย่างน้อย 1600 พิกเซล เว็บจะทำให้รูปมืดลงเล็กน้อยเพื่อให้อ่านตัวหนังสือได้', without: 'หน้าแรกใช้รูปน้ำตกที่มากับเว็บ' },
] as const
type Picture = (typeof PICTURES)[number]
const savePicture = (picture: Picture, value: string) => adminDb({ table: 'site_settings', action: 'upsert', data: { key: picture.key, value } })

function PickPicture({ label, main, onPick }: { label: string; main?: boolean; onPick: (file: File) => void }) {
  return (
    <label className={`${s.bt} ${main ? `${s.big} ${s.pr}` : ''} ${s.fileBt}`}>{label}
      <input type="file" accept="image/*" className={s.hiddenFile} onChange={e => { const file = e.target.files?.[0]; if (file) onPick(file); e.target.value = '' }} />
    </label>
  )
}

function PicturePreview({ picture, file, current, onPick, onClose, onSaved }: { picture: Picture; file: File; current: string; onPick: (f: File) => void; onClose: () => void; onSaved: (url: string) => void }) {
  const [preview, setPreview] = useState('')
  const save = useChange()
  const back = useBackCloses(true, save.busy, onClose)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function onSave() {
    let url = ''
    const ok = await save.run(async () => {
      // a new name each time: the picture in use is not touched until the setting is saved, and browsers don't show an old copy
      url = await uploadPicture('site-assets', `${picture.file}-${Date.now()}`, file)
      await savePicture(picture, url)
    })
    if (!ok) return
    onSaved(url)
    back.leave()
  }

  return (
    <FormFrame title="ตั้งค่าเว็บ" list="ตั้งค่าเว็บ" onCancel={back.cancel} onSave={() => void onSave()} saving={save.busy} blocked={null} error={save.error}>
      <div className={`${s.col} ${s.narrow}`}>
        <h2>{picture.title}: รูปใหม่ ยังไม่ได้บันทึก</h2>
        {preview && <img className={s.hero} src={preview} alt="รูปใหม่" />}
        <p className={s.hint}>ดูก่อนว่าถูกรูปไหม เมื่อกดบันทึก รูปนี้จะขึ้นบนหน้าแรก</p>
        <PickPicture label="เลือกรูปอื่น" onPick={onPick} />
        {current && <><p className={s.hint}>รูปที่ใช้อยู่ตอนนี้</p><img className={`${s.hero} ${s.small}`} src={current} alt="รูปที่ใช้อยู่" /></>}
      </div>
      {back.question}
    </FormFrame>
  )
}

function PictureSetting({ picture, value, onPick, onRemoved }: { picture: Picture; value: string; onPick: (f: File) => void; onRemoved: () => void }) {
  const [removing, setRemoving] = useState(false)
  const remove = useChange()

  async function onRemove() {
    if (!await remove.run(async () => { await savePicture(picture, '') })) return
    setRemoving(false)
    onRemoved()
  }

  return (
    <section className={s.col}>
      <h2>{picture.title}</h2>
      <p className={`${s.sm} ${s.mu}`}>{picture.hint}</p>
      {value ? <><img className={s.hero} src={value} alt={picture.title} /><span className={`${s.st} ${s.okText}`}>ใช้อยู่บนหน้าแรก</span></>
        : <p className={s.empty}>ยังไม่มีรูป {picture.without}</p>}
      <PickPicture main label={value ? 'เปลี่ยนรูป' : 'เลือกรูป'} onPick={onPick} />
      {value && <button className={`${s.bt} ${s.dg}`} onClick={() => setRemoving(true)}>เอารูปออก</button>}
      {removing && (
        <Sheet title={`เอา${picture.title}ออกไหม`} locked={remove.busy} onClose={() => setRemoving(false)}>
          <p className={s.mu}>{picture.without} จนกว่าจะใส่รูปใหม่</p>
          {remove.error ? <ErrorBox title="ยังไม่ได้เอารูปออก" error={remove.error} /> : null}
          <button className={`${s.bt} ${s.big} ${s.dg}`} disabled={remove.busy} onClick={() => void onRemove()}>เอารูปออก</button>
          <button className={`${s.bt} ${s.big}`} disabled={remove.busy} onClick={() => setRemoving(false)}>ยกเลิก</button>
        </Sheet>
      )}
    </section>
  )
}

function AirbnbLink({ value, onSaved }: { value: string; onSaved: (url: string) => void }) {
  const [text, setText] = useState(value)
  const [wrong, setWrong] = useState(false)
  const save = useChange()

  async function onSave() {
    const url = text.trim() ? airbnbUrl(text) : ''
    setWrong(url === null)
    if (url === null || !await save.run(async () => { await adminDb({ table: 'site_settings', action: 'upsert', data: { key: 'airbnb_url', value: url } }) })) return
    setText(url)
    onSaved(url)
  }

  return (
    <section className={s.col}>
      <h2>ลิงก์ห้องพักบน Airbnb</h2>
      <p className={`${s.sm} ${s.mu}`}>{value ? 'แถบห้องพักแสดงอยู่ท้ายหน้าแรก' : 'ยังไม่มีลิงก์ หน้าแรกไม่แสดงแถบห้องพัก'}</p>
      <Field label="ลิงก์ Airbnb" hint="เปิดหน้าห้องหรือหน้าโปรไฟล์ใน Airbnb แล้วก๊อปลิงก์มาวาง ลบให้ว่างแล้วบันทึกเพื่อซ่อนแถบนี้">
        <input className={s.in} type="url" inputMode="url" value={text} placeholder="https://www.airbnb.com/rooms/…" onChange={e => { setText(e.target.value); setWrong(false) }} />
      </Field>
      {wrong && <Box kind="er" title="ลิงก์นี้ใช้ไม่ได้"><p className={s.sm}>ต้องเป็นลิงก์หน้าห้องหรือโปรไฟล์ ที่ขึ้นต้นด้วย https://www.airbnb.com/ ลิงก์แบบย่อใช้ไม่ได้ ให้เปิดก่อนแล้วก๊อปจากช่องที่อยู่เว็บ</p></Box>}
      {save.error ? <ErrorBox title="ยังไม่ได้บันทึกลิงก์" error={save.error} /> : null}
      <button className={`${s.bt} ${s.big} ${s.pr}`} disabled={save.busy || text === value} onClick={() => void onSave()}>{save.busy ? 'กำลังบันทึก…' : 'บันทึกลิงก์'}</button>
    </section>
  )
}

export function SettingsTab({ header, onForm }: { header: ReactNode; onForm: (open: boolean) => void }) {
  const [values, setValues] = useState<Record<string, string> | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [chosen, setChosen] = useState<{ picture: Picture; file: File } | null>(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoadError(null)
    const { data, error } = await supabase.from('site_settings').select('key,value').in('key', [...PICTURES.map(p => p.key), 'airbnb_url'])
    if (error) setLoadError(new Error(error.message))
    else setValues(Object.fromEntries(data.map(r => [r.key, r.value ?? ''])))
  }, [])
  useEffect(() => { void load() }, [load])

  const changed = (picture: Picture, value: string, text: string) => { setValues(v => ({ ...v, [picture.key]: value })); setNotice(text) }
  const pick = (picture: Picture, file: File) => { setNotice(''); setChosen({ picture, file }); onForm(true); window.scrollTo(0, 0) }
  if (chosen) {
    const { picture, file } = chosen
    return <PicturePreview picture={picture} file={file} current={values?.[picture.key] ?? ''} onPick={f => setChosen({ picture, file: f })} onClose={() => { setChosen(null); onForm(false) }} onSaved={url => changed(picture, url, `เปลี่ยน${picture.title}แล้ว`)} />
  }

  return (
    <>
      {header}
      <div className={`${s.body} ${s.narrow}`}>
        {notice && <Box kind="ok" title="บันทึกแล้ว"><p className={s.sm}>{notice}</p><p className={s.sm}>หน้าแรกจะเปลี่ยนตามในราว 1 นาที ถ้ายังเห็นของเดิม ให้โหลดหน้าแรกซ้ำอีกครั้ง</p></Box>}
        {loadError ? <><ErrorBox title="โหลดการตั้งค่าไม่ได้" error={loadError} /><button className={s.bt} onClick={() => void load()}>ลองอีกครั้ง</button></>
          : values === null ? <p className={s.empty}>กำลังโหลด…</p>
          : <>
            {PICTURES.map(p => <PictureSetting key={p.key} picture={p} value={values[p.key] ?? ''} onPick={f => pick(p, f)} onRemoved={() => changed(p, '', `เอารูปออกแล้ว ${p.without}`)} />)}
            <AirbnbLink value={values.airbnb_url ?? ''} onSaved={url => { setValues(v => ({ ...v, airbnb_url: url })); setNotice(url ? 'บันทึกลิงก์ห้องพักแล้ว แถบห้องพักจะขึ้นท้ายหน้าแรก' : 'ซ่อนแถบห้องพักแล้ว') }} />
          </>}
      </div>
    </>
  )
}
