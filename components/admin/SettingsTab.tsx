'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { adminDb, pictureExt, uploadPicture } from './api'
import { Box, ErrorBox, FormFrame, Sheet, useBackCloses, useChange } from './ui'
import s from './admin.module.css'

const saveHero = (value: string) => adminDb({ table: 'site_settings', action: 'upsert', data: { key: 'hero_image_url', value } })

function PickPicture({ label, main, onPick }: { label: string; main?: boolean; onPick: (file: File) => void }) {
  return (
    <label className={`${s.bt} ${main ? `${s.big} ${s.pr}` : ''} ${s.fileBt}`}>{label}
      <input type="file" accept="image/*" className={s.hiddenFile} onChange={e => { const file = e.target.files?.[0]; if (file) onPick(file); e.target.value = '' }} />
    </label>
  )
}

function HeroPreview({ file, current, onPick, onClose, onSaved }: { file: File; current: string; onPick: (f: File) => void; onClose: () => void; onSaved: (url: string) => void }) {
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
      url = await uploadPicture('site-assets', `hero-${Date.now()}.${pictureExt(file)}`, file)
      await saveHero(url)
    })
    if (!ok) return
    onSaved(url)
    back.leave()
  }

  return (
    <FormFrame title="ตั้งค่าเว็บ" list="ตั้งค่าเว็บ" onCancel={back.cancel} onSave={() => void onSave()} saving={save.busy} blocked={null} error={save.error}>
      <div className={`${s.col} ${s.narrow}`}>
        <h2>รูปใหม่ ยังไม่ได้บันทึก</h2>
        {preview && <img className={s.hero} src={preview} alt="รูปใหม่" />}
        <p className={s.hint}>ดูก่อนว่าถูกรูปไหม เมื่อกดบันทึก รูปนี้จะแทนรูปเดิมบนหน้าแรก</p>
        <PickPicture label="เลือกรูปอื่น" onPick={onPick} />
        {current && <><p className={s.hint}>รูปที่ใช้อยู่ตอนนี้</p><img className={`${s.hero} ${s.small}`} src={current} alt="รูปที่ใช้อยู่" /></>}
      </div>
      {back.question}
    </FormFrame>
  )
}

export function SettingsTab({ header, onForm }: { header: ReactNode; onForm: (open: boolean) => void }) {
  const [hero, setHero] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [file, setFile] = useState<File | null>(null)
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(false)
  const remove = useChange()

  const load = useCallback(async () => {
    setLoadError(null)
    const { data, error } = await supabase.from('site_settings').select('value').eq('key', 'hero_image_url').maybeSingle()
    if (error) setLoadError(new Error(error.message))
    else setHero(data?.value ?? '')
  }, [])
  useEffect(() => { void load() }, [load])

  const pick = (f: File) => { setNotice(''); setFile(f); onForm(true); window.scrollTo(0, 0) }
  if (file) return <HeroPreview file={file} current={hero ?? ''} onPick={setFile} onClose={() => { setFile(null); onForm(false) }} onSaved={url => { setHero(url); setNotice('หน้าแรกใช้รูปใหม่แล้ว') }} />

  async function onRemove() {
    if (!await remove.run(async () => { await saveHero('') })) return
    setHero(''); setRemoving(false); setNotice('เอารูปออกแล้ว หน้าแรกใช้พื้นสีเข้มแทน')
  }

  return (
    <>
      {header}
      <div className={`${s.body} ${s.narrow}`}>
        {notice && <Box kind="ok" title="บันทึกแล้ว"><p className={s.sm}>{notice}</p></Box>}
        <h2>รูปใหญ่หน้าแรก</h2>
        <p className={`${s.sm} ${s.mu}`}>ใช้รูปแนวนอน กว้างอย่างน้อย 1920 พิกเซล เว็บจะทำให้รูปมืดลงเล็กน้อยเพื่อให้อ่านตัวหนังสือได้</p>
        {loadError ? <><ErrorBox title="โหลดรูปที่ใช้อยู่ไม่ได้" error={loadError} /><button className={s.bt} onClick={() => void load()}>ลองอีกครั้ง</button></>
          : hero === null ? <p className={s.empty}>กำลังโหลด…</p>
          : hero ? <><img className={s.hero} src={hero} alt="รูปใหญ่หน้าแรก" /><span className={`${s.st} ${s.okText}`}>ใช้อยู่บนหน้าแรก</span></>
          : <p className={s.empty}>ยังไม่มีรูป หน้าแรกใช้พื้นสีเข้ม</p>}
        <PickPicture main label={hero ? 'เปลี่ยนรูป' : 'เลือกรูป'} onPick={pick} />
        {hero && <button className={`${s.bt} ${s.dg}`} onClick={() => { setNotice(''); setRemoving(true) }}>เอารูปออก</button>}
      </div>
      {removing && (
        <Sheet title="เอารูปใหญ่หน้าแรกออกไหม" locked={remove.busy} onClose={() => setRemoving(false)}>
          <p className={s.mu}>หน้าแรกจะใช้พื้นสีเข้มแทน จนกว่าจะใส่รูปใหม่</p>
          {remove.error ? <ErrorBox title="ยังไม่ได้เอารูปออก" error={remove.error} /> : null}
          <button className={`${s.bt} ${s.big} ${s.dg}`} disabled={remove.busy} onClick={() => void onRemove()}>เอารูปออก</button>
          <button className={`${s.bt} ${s.big}`} disabled={remove.busy} onClick={() => setRemoving(false)}>ยกเลิก</button>
        </Sheet>
      )}
    </>
  )
}
