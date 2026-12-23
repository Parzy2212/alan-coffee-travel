'use client'
import { useEffect, useRef, useState } from 'react'
import { readMapLink, toPoint, type MapLink } from '@/lib/map-link'
import { isInLaos } from '@/lib/laos-border'
import { openMapLink } from './api'
import { Box, ErrorBox, Field } from './ui'
import s from './admin.module.css'

export type LatLng = { lat: string; lng: string }
type Reading = MapLink | { kind: 'dead' } | { kind: 'loading' } | { kind: 'failed'; error: unknown } | null

const keyOf = (v: LatLng) => `${v.lat.trim()},${v.lng.trim()}`

function MapPreview({ lat, lng }: { lat: number; lng: number }) {
  return <iframe className={s.map} title="หมุดบนแผนที่" src={`https://maps.google.com/maps?q=${lat},${lng}&z=14&output=embed`} />
}

// `onBlock` says why saving has to wait (null = nothing to wait for).
export function LocationField({ value, saved, onChange, onBlock }: {
  value: LatLng; saved: LatLng; onChange: (v: LatLng) => void; onBlock: (reason: string | null) => void
}) {
  const [text, setText] = useState('')
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [reading, setReading] = useState<Reading>(null)
  const [manual, setManual] = useState(false)
  const [settled, setSettled] = useState(keyOf(value))
  const [border, setBorder] = useState<{ key: string; answer: 'in' | 'out' | 'unknown' } | null>(null)
  const [confirmed, setConfirmed] = useState('')
  const [pasteHelp, setPasteHelp] = useState(false)
  const request = useRef(0)
  const byHand = useRef<LatLng | null>(null) // numbers the owner typed: no failed or cleared link may take them away
  const without = () => byHand.current ?? saved // the point when there is no readable link

  const key = keyOf(value)
  const point = toPoint(value.lat, value.lng)
  const empty = !value.lat.trim() && !value.lng.trim()
  const isSaved = key === keyOf(saved)
  const outside = !isSaved && border?.key === key && border.answer === 'out'
  const checking = !!point && !isSaved && border?.key !== key

  // typing a number by hand changes the point on every key: wait for a pause before the map and the border check
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), manual ? 600 : 0)
    return () => clearTimeout(t)
  }, [key, manual])

  useEffect(() => {
    if (isSaved || settled !== key) return
    const p = toPoint(value.lat, value.lng)
    if (!p) return
    let stale = false
    isInLaos(p.lat, p.lng).then(
      yes => { if (!stale) setBorder({ key, answer: yes ? 'in' : 'out' }) },
      e => { console.error('Laos border check:', e); if (!stale) setBorder({ key, answer: 'unknown' }) },
    )
    return () => { stale = true }
  }, [isSaved, settled, key, value.lat, value.lng])

  const block = reading?.kind === 'loading' || (text.trim() && !reading) ? 'รออ่านลิงก์…'
    : !empty && !point ? 'พิกัดยังไม่ถูกต้อง'
    : checking ? 'กำลังตรวจตำแหน่ง…'
    : outside && confirmed !== key ? 'กดยืนยันจุดก่อน'
    : null
  useEffect(() => { onBlock(block) }, [block, onBlock])

  function show(r: Exclude<Reading, null>) {
    setReading(r)
    onChange(r.kind === 'point' ? { lat: String(r.lat), lng: String(r.lng) } : without())
  }

  useEffect(() => () => clearTimeout(pause.current), [])

  async function read(input: string) {
    clearTimeout(pause.current)
    const mine = ++request.current
    if (!input.trim()) { setReading(null); onChange(without()); return }
    const found = readMapLink(input)
    if (found.kind !== 'short') { show(found); return }
    show({ kind: 'loading' })
    let answer: Exclude<Reading, null>
    try {
      answer = await openMapLink(found.url)
    } catch (error) {
      answer = { kind: 'failed', error }
    }
    if (mine === request.current) show(answer)
  }

  // Any change makes the point read before worthless: it goes away at once, and the new text is read after a short pause.
  function typed(next: string) {
    request.current++
    setText(next)
    setReading(null)
    onChange(without())
    clearTimeout(pause.current)
    pause.current = setTimeout(() => void read(next), 500)
  }

  // Numbers typed by hand win over the link, also over one that is still being opened.
  function typedNumbers(next: LatLng) {
    clearTimeout(pause.current)
    request.current++
    setText('')
    setReading(null)
    byHand.current = next
    onChange(next)
  }

  async function paste() {
    let clip: string
    try {
      clip = await navigator.clipboard.readText()
    } catch {
      setPasteHelp(true) // the browser said no: the owner pastes by hand
      return
    }
    setPasteHelp(false)
    setText(clip)
    void read(clip)
  }

  const link = readMapLink(text)
  const failed = reading && (reading.kind === 'no-point' || reading.kind === 'many' || reading.kind === 'not-maps' || reading.kind === 'dead' || reading.kind === 'failed')
  const fresh = reading?.kind === 'point' && !manual

  return (
    <section className={s.col}>
      <h2>ตำแหน่งบนแผนที่</h2>

      {isSaved && point && !failed && (
        <>
          <MapPreview {...point} />
          <p className={s.sm}><span className={s.okText}>ตำแหน่งที่บันทึกไว้</span> <span className={s.mu}>{key.replace(',', ', ')}</span></p>
        </>
      )}

      <Field label={isSaved && point ? 'เปลี่ยนตำแหน่ง: วางลิงก์ Google Maps ใหม่' : 'ลิงก์จาก Google Maps'}>
        <span className={s.row}>
          <input className={s.in} value={text} placeholder="ลิงก์หรือตัวเลขพิกัด" autoComplete="off" autoCapitalize="none" spellCheck={false}
            onChange={e => typed(e.target.value)}
            onBlur={() => { if (text.trim() && !reading) void read(text) }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void read(text) } }} />
          {text
            ? <button type="button" className={s.bt} onClick={() => { setText(''); void read('') }}>ล้าง</button>
            : <button type="button" className={`${s.bt} ${s.pr}`} onClick={() => void paste()}>วาง</button>}
        </span>
      </Field>
      {pasteHelp && !text && <p className={s.hint}>เบราว์เซอร์นี้ไม่ให้วางด้วยปุ่ม แตะค้างในช่องด้านบน แล้วเลือก “วาง”</p>}

      {reading?.kind === 'loading' && <div className={s.card} role="status"><b>กำลังอ่านลิงก์…</b><p className={s.hint}>ปกติใช้เวลาไม่กี่วินาที</p></div>}
      {reading?.kind === 'no-point' && (
        <>
          <Box kind="er" title="ลิงก์นี้ไม่มีตำแหน่ง">
            <p className={s.sm}>ลิงก์ไม่ได้บอกจุดที่แน่นอน ระบบจึงไม่เดาตำแหน่งให้ ลองแบบนี้</p>
            <ol className={s.sm}>
              <li>กดปุ่ม “เปิดลิงก์เดิม” ด้านล่าง</li>
              <li>แตะค้างบนแผนที่จนมีหมุดสีแดงขึ้น</li>
              <li>กด “แชร์” คัดลอกลิงก์ใหม่ แล้วนำมาวาง</li>
            </ol>
          </Box>
          <a className={s.bt} href={reading.url} target="_blank" rel="noopener noreferrer">เปิดลิงก์เดิม</a>
        </>
      )}
      {reading?.kind === 'many' && (
        <Box kind="er" title="มีมากกว่าหนึ่งตำแหน่งในช่องนี้">
          <p className={s.sm}>ระบบจึงไม่เดาว่าใช้อันไหน กด “ล้าง” แล้ววางเฉพาะลิงก์ที่ต้องการ</p>
        </Box>
      )}
      {reading?.kind === 'not-maps' && (
        <Box kind="er" title="ไม่ใช่ลิงก์ Google Maps">
          <p className={s.sm}>กด “ล้าง” แล้วคัดลอกลิงก์จากแอป Google Maps มาวาง หรือใส่ตัวเลขพิกัด เช่น 15.18, 106.12</p>
        </Box>
      )}
      {reading?.kind === 'dead' && (
        <Box kind="er" title="ลิงก์นี้เปิดไม่ได้">
          <p className={s.sm}>อาจคัดลอกมาไม่ครบ ลองคัดลอกลิงก์จาก Google Maps ใหม่อีกครั้ง</p>
        </Box>
      )}
      {reading?.kind === 'failed' && (
        <>
          <ErrorBox title="อ่านลิงก์ไม่ได้" error={reading.error} />
          <button type="button" className={s.bt} onClick={() => void read(text)}>ลองอีกครั้ง</button>
        </>
      )}

      {fresh && !outside && (
        reading.exact
          ? <Box kind="ok" title={isSaved ? 'ตรงกับตำแหน่งที่บันทึกไว้' : 'พบตำแหน่งแล้ว'}><p className={s.sm}>ดูว่าหมุดตรงจุดไหม ถ้าตรงแล้วกดบันทึก</p></Box>
          : <Box kind="wa" title="ได้แค่จุดกลางจอแผนที่"><p className={s.sm}>ลิงก์นี้ไม่ได้ปักหมุดไว้ จุดอาจคลาดเคลื่อน ดูหมุดให้ดีก่อนกดบันทึก</p></Box>
      )}

      {failed && isSaved && point && (
        <>
          <p className={s.hint}>ตำแหน่งที่บันทึกไว้ (ยังไม่เปลี่ยน)</p>
          <MapPreview {...point} />
        </>
      )}

      {manual && (
        <div className={`${s.card} ${s.col}`}>
          <div className={s.two}>
            <Field label="ละติจูด (เลขตัวแรก)"><input className={s.in} inputMode="decimal" value={value.lat} onChange={e => typedNumbers({ ...value, lat: e.target.value })} /></Field>
            <Field label="ลองจิจูด (ตัวที่สอง)"><input className={s.in} inputMode="decimal" value={value.lng} onChange={e => typedNumbers({ ...value, lng: e.target.value })} /></Field>
          </div>
          <p className={s.hint}>ในลาว เลขตัวแรกอยู่ราว 14–22 ตัวที่สองราว 100–107</p>
          {empty && !isSaved && <p className={s.waText}>ถ้าบันทึกตอนนี้ ตำแหน่งเดิมจะถูกลบ</p>}
        </div>
      )}

      {outside && (
        <Box kind="wa" title="จุดนี้อยู่นอกประเทศลาว">
          <p className={s.sm}>ถ้าวางผิดลิงก์ ให้กด “ล้าง” แล้ววางใหม่ ถ้าตั้งใจให้อยู่นอกลาว กดยืนยันก่อนบันทึก</p>
        </Box>
      )}
      {!isSaved && point && settled === key && (
        <>
          <MapPreview {...point} />
          <p className={s.hint}>พิกัด {key.replace(',', ', ')}</p>
        </>
      )}
      {outside && (confirmed === key
        ? <p className={s.okText}>ยืนยันแล้วว่าใช้จุดนี้</p>
        : <button type="button" className={s.bt} onClick={() => setConfirmed(key)}>ยืนยันว่าใช้จุดนี้</button>)}
      {!isSaved && border?.key === key && border.answer === 'unknown' && (
        <p className={s.waText}>ตรวจไม่ได้ว่าจุดนี้อยู่ในลาวไหม ดูหมุดบนแผนที่ให้ดีก่อนบันทึก</p>
      )}

      {!text && !manual && !(isSaved && point) && (
        <>
          <div className={`${s.card} ${s.onPhone}`}>
            <b>หาลิงก์จากมือถือ</b>
            <ol className={s.hint}><li>เปิด Google Maps แล้วแตะค้างตรงจุดที่ต้องการ</li><li>กด “แชร์” แล้วกด “คัดลอก”</li><li>กลับมาที่นี่แล้วกด “วาง”</li></ol>
          </div>
          <div className={`${s.card} ${s.onWide}`}>
            <b>หาลิงก์จากคอม</b>
            <ol className={s.hint}><li>เปิด Google Maps แล้วคลิกตรงจุดที่ต้องการ</li><li>คลิกตัวเลขพิกัดที่ขึ้นมา แล้วกด “แชร์” และ “คัดลอกลิงก์”</li><li>กลับมาที่นี่แล้วกด “วาง”</li></ol>
          </div>
        </>
      )}

      <button type="button" className={s.textBt} onClick={() => setManual(!manual)}>{manual ? 'ซ่อนช่องตัวเลขพิกัด' : 'กรอกตัวเลขพิกัดเอง'}</button>
      {link.kind === 'short' && fresh && <a className={s.textBt} href={link.url} target="_blank" rel="noopener noreferrer">เปิดลิงก์ใน Google Maps</a>}
    </section>
  )
}
