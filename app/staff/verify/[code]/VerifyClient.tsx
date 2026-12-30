'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { isNetworkError } from '@/lib/supabase-auth'
import { getFaceApi } from '@/lib/faceapi'
import { REQUIRED_BLINKS, useFaceCheck } from '@/lib/use-face-check'
import { GPS_DENIED_TEXT, GPS_UNAVAILABLE_TEXT, useGps, type GpsFix } from '@/lib/use-gps'
import { MAX_GPS_ERROR_M, actionLabel, fmtCountdown, fmtDistance, fmtTime, outcomeText, submitClock, type ClockAction, type ClockOutcome } from '@/lib/clock-verify'
import { BAD, CARD, CTL, MAIN, OK, PAGE, WARN, tint } from '@/lib/site-colors'
import { ReasonBox, ResultIcon, Spinner, goldButton, useSecondsLeft } from '@/components/staff/shared'

type Opened = { action: ClockAction; name: string; name_th: string | null; face_descriptor: number[]; photo_path: string; until: number }
type Dead = 'CODE_INVALID' | 'CODE_USED' | 'CODE_EXPIRED'

const DEAD_TEXT: Record<Dead, { title: string; reason: string }> = {
  CODE_INVALID: { title: 'เปิดหน้านี้ไม่ได้', reason: 'ลิงก์ไม่ถูกต้อง ให้สแกน QR จากจอลงเวลาของร้านอีกครั้ง' },
  CODE_USED: { title: 'QR นี้ใช้ไปแล้ว', reason: 'QR ใช้ได้ครั้งเดียว ดูผลที่จอลงเวลาของร้าน ถ้ายังไม่ได้ลงเวลา ให้กด "เริ่มใหม่" ที่จอนั้น' },
  CODE_EXPIRED: { title: 'QR หมดอายุแล้ว', reason: 'ยังไม่ได้ลงเวลา กด "สร้าง QR ใหม่" ที่จอลงเวลาของร้าน แล้วสแกนอีกครั้ง' },
}
// a coarse first reading usually improves within seconds; after this the server gets what there is and says why not
const GPS_SETTLE_MS = 10_000
const FAINT = 'var(--site-sec)'

const netText = (e: { code?: string; message: string }) =>
  isNetworkError(e) ? 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด' : `ระบบมีปัญหา (${e.message})`

function Shell({ corner, children }: { corner: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="staff-look" style={{ minHeight: '100dvh', backgroundColor: PAGE, color: 'var(--site-text)', fontFamily: 'var(--font-body, Inter, sans-serif)' }}>
      <style>{`.v-h1{font-size:22px;line-height:1.35;font-weight:700;margin:0}`}</style>
      <div style={{ maxWidth: 480, minHeight: '100dvh', margin: '0 auto', padding: '18px 20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <b style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: 18 }}>ALAN</b>
          <small style={{ fontSize: 12, color: MAIN, fontVariantNumeric: 'tabular-nums' }}>{corner}</small>
        </div>
        {children}
      </div>
    </main>
  )
}

function Ending({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <Shell corner="ยืนยันลงเวลา">
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center' }}>
        <ResultIcon ok={ok} />
        <h1 className="v-h1">{title}</h1>
        {children}
      </div>
    </Shell>
  )
}

export default function VerifyClient({ code }: { code: string }) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [openErr, setOpenErr] = useState('')
  const [dead, setDead] = useState<Dead | null>(null)
  const [outcome, setOutcome] = useState<ClockOutcome | null>(null)

  const open = useCallback(async () => {
    setOpenErr('')
    const { data, error } = await supabase.rpc('clock_code_open', { p_code: code })
    if (error) { setOpenErr(netText(error)); return }
    if (!data.success) { setDead(data.error); return }
    setOpened({ ...data, until: Date.now() + data.seconds_left * 1000 })
  }, [code])
  useEffect(() => {
    void open()
    // 7 MB of models, the small ones first: start now, while the person reads. A failure is shown when the check itself asks for them.
    getFaceApi().catch(e => console.warn('[verify] preload:', e))
  }, [open])

  if (outcome) {
    const bad = outcome.result === 'ok' ? null : outcomeText(outcome, 'มือถือ')
    return (
      <Ending ok={!bad} title={bad ? bad.title : `ลงเวลา${actionLabel(outcome.action)}แล้ว`}>
        {bad
          ? <ReasonBox>{bad.reason}</ReasonBox>
          : <p style={{ margin: '10px 0 0', color: FAINT, fontSize: 15, lineHeight: 1.6 }}>
              {fmtTime(outcome.time)} · ห่างจากร้าน {fmtDistance(outcome.distance_m ?? 0)}<br />ปิดหน้านี้ได้เลย
            </p>}
      </Ending>
    )
  }
  if (dead) return <Ending ok={false} title={DEAD_TEXT[dead].title}><ReasonBox>{DEAD_TEXT[dead].reason}</ReasonBox></Ending>
  if (!opened) return (
    <Shell corner="ยืนยันลงเวลา">
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, fontSize: 14, color: FAINT, textAlign: 'center' }}>
        {openErr
          ? <><span role="alert" style={{ color: 'var(--site-bad)' }}>{openErr}</span><button onClick={() => void open()} style={goldButton}>ลองใหม่</button></>
          : <><Spinner />กำลังเปิด...</>}
      </div>
    </Shell>
  )
  return <Check code={code} opened={opened} onDead={setDead} onOutcome={setOutcome} />
}

function Check({ code, opened, onDead, onOutcome }: {
  code: string
  opened: Opened
  onDead: (d: Dead) => void
  onOutcome: (o: ClockOutcome) => void
}) {
  const left = useSecondsLeft(opened.until)
  const [started, setStarted] = useState(false)
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState('')
  const [settled, setSettled] = useState(false)
  const gps = useGps()
  const face = useFaceCheck(opened.face_descriptor, setPhoto)
  const hasFix = gps.fix !== null
  const name = opened.name_th ?? opened.name

  // once the face passes, a still coarse GPS gets GPS_SETTLE_MS to improve
  useEffect(() => {
    if (!photo || !hasFix) return
    const id = setTimeout(() => setSettled(true), GPS_SETTLE_MS)
    return () => clearTimeout(id)
  }, [photo, hasFix])

  const send = useCallback(async (blob: Blob, fix: GpsFix) => {
    setSending(true); setSendErr('')
    const answer = await submitClock(supabase, { code, photo_path: opened.photo_path }, blob, fix)
    setSending(false)
    if ('outcome' in answer) onOutcome(answer.outcome)
    else if ('error' in answer) setSendErr(netText(answer.error))
    else if (answer.refused === 'PHOTO_MISSING') setSendErr('ส่งรูปไม่สำเร็จ')
    else onDead(answer.refused)
  }, [code, opened.photo_path, onDead, onOutcome])

  const goodFix = gps.fix !== null && gps.fix.accuracy <= MAX_GPS_ERROR_M
  const sentFor = useRef<Blob | null>(null)
  useEffect(() => {
    if (!photo || !gps.fix || (!goodFix && !settled) || sentFor.current === photo) return
    sentFor.current = photo  // one automatic try per photo; after an error the person presses the button
    void send(photo, gps.fix)
  }, [photo, gps.fix, goodFix, settled, send])

  // a submit on its way, or one whose answer was lost, may have gone through: only the server can say
  useEffect(() => { if (left === 0 && !sending && !sendErr) onDead('CODE_EXPIRED') }, [left, sending, sendErr, onDead])

  function begin() {
    setStarted(true); setPhoto(null); setSettled(false)
    gps.start()
    void face.start()
  }

  if (!started) return (
    <Shell corner="ยืนยันลงเวลา">
      <div>
        <div style={{ fontSize: 14, color: FAINT }}>สวัสดี {name}</div>
        <h1 className="v-h1" style={{ marginTop: 4 }}>ยืนยันตัวตนเพื่อลงเวลา{actionLabel(opened.action)}</h1>
      </div>
      {[
        { t: 'กล้องหน้า', d: 'ใช้ตรวจว่าเป็นคุณจริง ต้องกะพริบตา 2 ครั้ง ระบบเก็บรูปตอนยืนยันไว้ให้เจ้าของร้านดูย้อนหลัง', icon: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></> },
        { t: 'ตำแหน่ง (GPS)', d: 'ใช้ตรวจว่าคุณอยู่ที่ร้าน ต้องอยู่ห่างร้านไม่เกิน 100 เมตร', icon: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></> },
      ].map(p => (
        <div key={p.t} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: 16, borderRadius: 12, backgroundColor: CARD, border: '1px solid var(--site-line)' }}>
          <div style={{ flex: 'none', width: 40, height: 40, borderRadius: 10, backgroundColor: tint(MAIN, 12), color: MAIN, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">{p.icon}</svg>
          </div>
          <div>
            <b style={{ display: 'block', fontSize: 15, marginBottom: 3 }}>{p.t}</b>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: FAINT }}>{p.d}</p>
          </div>
        </div>
      ))}
      <div style={{ flex: 1 }} />
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: FAINT, textAlign: 'center' }}>เมื่อกดปุ่ม มือถือจะถามสิทธิ์ 2 ครั้ง ให้กด &quot;อนุญาต&quot; ทั้งสองครั้ง</p>
      <button onClick={begin} style={goldButton}>อนุญาตและเริ่มยืนยัน</button>
      <p style={{ margin: 0, fontSize: 12, color: FAINT, textAlign: 'center' }}>หมดเวลาใน {fmtCountdown(left)}</p>
    </Shell>
  )

  const faceMsg =
    sending ? 'กำลังส่ง...'
    : photo ? (gps.fix ? 'ใบหน้าตรงกัน กำลังรอตำแหน่งที่แม่นขึ้น...' : 'ใบหน้าตรงกัน รอตำแหน่งของมือถือ')
    : face.waitText ? face.waitText
    : !face.faceFound ? 'ไม่พบใบหน้า เข้ามาในกรอบ'
    : `เจอใบหน้าแล้ว กะพริบตาอีก ${REQUIRED_BLINKS - face.blinks} ครั้ง`
  const problem =
    sendErr ? { text: sendErr, label: 'ส่งอีกครั้ง', act: () => { if (photo && gps.fix) void send(photo, gps.fix) } }
    : face.status === 'error' && face.error ? (face.error.kind === 'models'
        ? { text: face.error.text, label: 'โหลดหน้าใหม่', act: () => window.location.reload() }
        : { text: face.error.text, label: 'ลองใหม่', act: () => void face.start() })
    : face.status === 'fail' ? { text: 'ใบหน้าไม่ตรงกับที่บันทึกไว้ หันหน้าตรงในที่สว่างแล้วลองใหม่', label: 'ลองใหม่', act: () => void face.start() }
    : face.status === 'no_face' ? { text: 'ไม่พบใบหน้าในภาพ ลองใหม่', label: 'ลองใหม่', act: () => void face.start() }
    : null
  const frame = face.faceFound || photo ? OK : CTL
  const gpsBad = gps.status === 'denied' || gps.status === 'unavailable'
  const gpsColor = goodFix ? OK : gpsBad ? BAD : WARN

  return (
    <Shell corner={`หมดเวลาใน ${fmtCountdown(left)}`}>
      <h1 className="v-h1">กะพริบตา 2 ครั้ง</h1>
      {/* height limit: the GPS line below must stay on screen on a short phone */}
      <div style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', aspectRatio: '3 / 4', maxHeight: '62dvh', backgroundColor: 'var(--site-bg)', border: `2px solid ${frame}` }}>
        {face.cameraOn && <video ref={face.videoRef} autoPlay playsInline muted style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
        {face.preview && <img src={face.preview} alt="รูปที่ถ่าย" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
        <div aria-hidden style={{ position: 'absolute', left: '50%', top: '44%', height: '58%', aspectRatio: '3 / 4', transform: 'translate(-50%, -50%)', border: `3px solid ${frame}`, borderRadius: '50%' }} />
        {!problem && <div role="status" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: '10px 12px', borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: 14, textAlign: 'center' }}>{faceMsg}</div>}
      </div>
      <div role="img" aria-label={`กะพริบตาแล้ว ${face.blinks} จาก ${REQUIRED_BLINKS} ครั้ง`} style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
        {Array.from({ length: REQUIRED_BLINKS }).map((_, i) => <i key={i} style={{ width: 44, height: 8, borderRadius: 99, backgroundColor: face.blinks > i ? MAIN : CTL }} />)}
      </div>
      {problem && (
        <div>
          <ReasonBox>{problem.text}</ReasonBox>
          <button onClick={problem.act} style={{ ...goldButton, width: '100%', marginTop: 12 }}>{problem.label}</button>
        </div>
      )}
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 10, fontSize: 14, lineHeight: 1.5,
        backgroundColor: tint(gpsColor, 8), border: `1px solid ${tint(gpsColor, 30)}`, color: goodFix ? 'var(--site-ok)' : gpsBad ? 'var(--site-bad)' : 'var(--site-warn)' }}>
        {goodFix && <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12l5 5 9-10" /></svg>}
        <span style={{ flex: 1 }}>
          {gps.status === 'denied' ? GPS_DENIED_TEXT
            : gps.status === 'unavailable' ? GPS_UNAVAILABLE_TEXT
            : !gps.fix ? 'กำลังหาตำแหน่ง...'
            : goodFix ? `ได้ตำแหน่งแล้ว · แม่นยำประมาณ ${fmtDistance(Math.round(gps.fix.accuracy))}`
            : `ตำแหน่งยังไม่ชัด คลาดเคลื่อนได้ถึง ${fmtDistance(Math.round(gps.fix.accuracy))} ขยับไปใกล้หน้าต่างหรือประตู`}
        </span>
        {gpsBad && <button onClick={gps.start} style={{ flex: 'none', padding: '8px 14px', borderRadius: 8, border: `1px solid ${tint(MAIN, 35)}`, backgroundColor: tint(MAIN, 8), color: MAIN, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>ลองใหม่</button>}
      </div>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: FAINT, textAlign: 'center' }}>วางมือถือให้หน้าอยู่ในกรอบ ที่สว่างพอ</p>
    </Shell>
  )
}
