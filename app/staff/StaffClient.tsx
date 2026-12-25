'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { authClient, isNetworkError } from '@/lib/supabase-auth'
import { useShop } from '@/lib/use-shop'
import { REQUIRED_BLINKS, hasCamera, useFaceCheck } from '@/lib/use-face-check'
import { GPS_DENIED_TEXT, GPS_UNAVAILABLE_TEXT, useGps } from '@/lib/use-gps'
import { MAX_GPS_ERROR_M, actionLabel, codeRefusalText, fmtCountdown, fmtDistance, fmtTime, submitClock, type ClockAction, type ClockCode, type ClockOutcome } from '@/lib/clock-verify'
import { Avatar, BLACK, BORDER, CARD, GOLD, GREEN, ORANGE, RED, Spinner, lineButton } from '@/components/staff/shared'
import { ClockQr, ClockResult, type KioskResult, type LiveCode } from '@/components/staff/ClockQr'

// ─── Types ────────────────────────────────────────────────────────────────────

type Phase = 'select' | 'pin' | 'face_verify' | 'action' | 'qr' | 'result' | 'dashboard' | 'leave_request'

type StaffEntry = {
  id: string; name: string; name_th: string | null
  avatar_url: string | null; scheduled_start_time: string | null
  face_descriptor: number[] | null
}
// Same main name as the POS list (employees); the Thai name is extra
const staffLabel = (s: StaffEntry) => s.name_th ? `${s.name} · ${s.name_th}` : s.name
type TodayRow = { id: string; clock_in: string | null; clock_out: string | null; today_status: string | null }
type TodayRecord = { clock_in: string | null; clock_out: string | null; status: string | null }
type PinLock = { staffId: string; until: number }

// ─── Helpers ──────────────────────────────────────────────────────────────────

const NET_HINT = 'เช็คว่าเครื่องต่ออินเทอร์เน็ตอยู่ แล้วกด "ลองใหม่" ถ้ายังไม่ได้ ให้แจ้งผู้จัดการ'
// The kiosk runs on the shop's cashier account, so 42501 means the signed-in account is not staff of
// this shop (dbErrorText's text asks for an owner / manager, which is wrong here).
function kioskErrText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return 'บัญชีที่เข้าสู่ระบบบนเครื่องนี้ไม่ใช่บัญชีพนักงานของร้าน ให้ผู้จัดการเข้าสู่ระบบด้วยบัญชีแคชเชียร์ของร้าน'
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด'
  return error.message
}
// every PIN function raises PIN_LOCKED with the seconds left in DETAIL while the 047 counter is locked;
// the attempt that locks it is returned instead, with locked_seconds > 0
function pinLockedSeconds(error: { message: string; details?: string | null }): number | null {
  if (error.message !== 'PIN_LOCKED') return null
  const s = Number(error.details)
  return Number.isFinite(s) && s > 0 ? Math.ceil(s) : null
}
function toTodayMap(rows: TodayRow[] | null): Record<string, TodayRecord> {
  return Object.fromEntries((rows ?? []).map(r => [r.id, { clock_in: r.clock_in, clock_out: r.clock_out, status: r.today_status }]))
}
// a PIN kept for the next step must not wait on the shop device for whoever comes next
const IDLE_HOME_MS = 180_000
const LOCK_TEXT = 'ใส่ PIN ผิดหลายครั้ง ล็อกไว้ชั่วคราว'
// one small insert; the request is cancelled at the limit, but it may already have reached the server
const LEAVE_SEND_MS = 30_000
const LEAVE_SLOW_TEXT = 'ส่งคำขอลาไม่ทันเวลา อินเทอร์เน็ตอาจช้าหรือหลุด ยังไม่รู้ว่าส่งถึงหรือไม่ ให้แจ้งผู้จัดการตรวจก่อนส่งซ้ำ'
// checking a PIN is two quick reads; past this the network is not coming back in time
const PIN_CHECK_MS = 20_000
const PIN_SLOW_TEXT = 'ตรวจ PIN ไม่ทันเวลา อินเทอร์เน็ตอาจช้าหรือหลุด ลองใส่ PIN ใหม่ ถ้ายังไม่ได้ให้แจ้งผู้จัดการ'
function clockErrText(error: { code?: string; message: string }): string {
  return `บันทึกเวลาไม่สำเร็จ: ${kioskErrText(error)}`
}
// making a code or uploading the photo records nothing; once any clock_code_submit of this person's turn went out,
// a time may have been recorded, and a blind retry could turn a clock-in that went through into a clock-out.
const SAVE_TIMEOUT_UNKNOWN: KioskResult = {
  title: 'ไม่ได้รับคำตอบจากระบบ',
  message: 'รอเกิน 3 นาทีแล้ว ยังไม่รู้ว่าบันทึกเวลาสำเร็จหรือไม่ ดูสถานะที่ชื่อของคุณในหน้ารายชื่อก่อน ถ้ายังไม่ได้ลงเวลา ให้ลองใหม่ หรือแจ้งผู้จัดการ',
}
const SAVE_TIMEOUT_NOT_SAVED: KioskResult = {
  title: 'ไม่ได้รับคำตอบจากระบบ',
  message: 'รอเกิน 3 นาทีแล้ว ยังไม่ได้ลงเวลา ให้ลองใหม่ หรือแจ้งผู้จัดการ',
}

// No state is touched here: the caller applies the answer only if the same person is still on screen.
type CodeAnswer = { code: ClockCode } | { lockSeconds: number } | { message: string; again: boolean }
async function newCode(staff: StaffEntry, act: ClockAction, code: string, signal: AbortSignal): Promise<CodeAnswer> {
  const { data, error } = await authClient.rpc('clock_code_create', { p_staff_id: staff.id, p_pin: code, p_action: act }).abortSignal(signal)
  if (error) {
    const lockSeconds = pinLockedSeconds(error)
    return lockSeconds ? { lockSeconds } : { message: clockErrText(error), again: true }
  }
  if (data.success) return { code: data as ClockCode }
  if (data.error === 'PIN_WRONG') {
    return data.locked_seconds > 0 ? { lockSeconds: data.locked_seconds } : { message: 'PIN ไม่ถูกต้อง (อาจถูกเปลี่ยนระหว่างนี้) กลับหน้าแรกแล้วใส่ PIN ใหม่', again: false }
  }
  return { message: codeRefusalText(data.error) ?? `บันทึกเวลาไม่สำเร็จ (${data.error})`, again: false }
}

// ─── Face Verify (Liveness via Blink Detection) ──────────────────────────────

function FaceVerify({ staff, onPass, onBack, onUsePhone, phoneBusy }: {
  staff: StaffEntry
  onPass: (blob: Blob) => void
  onBack: () => void
  onUsePhone: () => void
  phoneBusy: boolean
}) {
  const registered = staff.face_descriptor?.length === 128
  const { status, cameraOn, waitText, blinks, faceFound, preview, distance, error, videoRef, start } = useFaceCheck(staff.face_descriptor, onPass)
  useEffect(() => { if (registered) void start() }, [registered, start])

  const accuracy = distance !== null ? Math.round(Math.max(0, (1 - distance / 0.8)) * 100) : null
  const problem =
    status === 'error' && error ? { color: RED, text: error.text }
    : status === 'fail' ? { color: RED, text: `ใบหน้าไม่ตรง กรุณาลองใหม่${accuracy !== null ? ` (ตรงกัน ${accuracy}%)` : ''}` }
    : status === 'no_face' ? { color: ORANGE, text: 'ไม่พบใบหน้าในภาพ กรุณาลองใหม่' }
    : null

  return (
    <div style={{ width: '100%', maxWidth: 440, padding: '36px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <button onClick={onBack} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 13 }}>← กลับ</button>
      <div>
        <div style={{ fontSize: 17, fontWeight: 700 }}>ยืนยันตัวตนด้วยใบหน้า</div>
        {registered && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 4 }}>กะพริบตา 2 ครั้ง เพื่อยืนยันว่าเป็นบุคคลจริง</div>}
      </div>

      {!registered && (
        <div style={{ padding: 24, borderRadius: 12, border: `1px solid ${RED}44`, backgroundColor: `${RED}08`, textAlign: 'center' }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>⚠️</div>
          <div style={{ fontSize: 14, color: RED, fontWeight: 600 }}>ยังไม่ได้บันทึกใบหน้า</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 6 }}>กรุณาติดต่อผู้จัดการเพื่อบันทึกใบหน้าก่อนใช้งาน</div>
        </div>
      )}

      {(status === 'loading' || status === 'verifying') && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px', borderRadius: 10, backgroundColor: `${GOLD}10`, border: `1px solid ${GOLD}22` }}>
          <Spinner />
          <span style={{ fontSize: 13, color: GOLD }}>{waitText}</span>
        </div>
      )}

      {cameraOn && (
        <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', backgroundColor: '#000',
          border: `2px solid ${faceFound ? GREEN : BORDER}`, transition: 'border-color .3s' }}>
          <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', display: 'block', maxHeight: 300, objectFit: 'cover' }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '20px 16px 14px', background: 'linear-gradient(transparent, rgba(0,0,0,0.82))' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginBottom: 8 }}>
              {Array.from({ length: REQUIRED_BLINKS }).map((_, i) => {
                const done = blinks > i, next = blinks === i
                return (
                  <div key={i} style={{ width: 28, height: 28, borderRadius: '50%',
                    backgroundColor: done ? GREEN : next ? `${GOLD}33` : 'rgba(255,255,255,0.1)',
                    border: `2px solid ${done ? GREEN : next ? GOLD : 'rgba(255,255,255,0.2)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, transition: 'all .2s' }}>
                    {done ? '✓' : ''}
                  </div>
                )
              })}
            </div>
            <div role="status" style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, color: faceFound ? '#fff' : 'rgba(255,255,255,0.6)' }}>
              {waitText ?? (faceFound ? `กะพริบตา ${blinks}/${REQUIRED_BLINKS} ครั้ง` : 'ไม่พบใบหน้า — เข้ามาในกรอบ')}
            </div>
          </div>
        </div>
      )}

      {preview && <img src={preview} alt="รูปที่ถ่าย" style={{ width: '100%', borderRadius: 12, maxHeight: 240, objectFit: 'cover' }} />}

      {problem && (
        <div role="alert" style={{ padding: 18, borderRadius: 10, border: `1px solid ${problem.color}44`, backgroundColor: `${problem.color}08`, textAlign: 'center' }}>
          <div style={{ color: problem.color, fontSize: 14, lineHeight: 1.5, marginBottom: 14 }}>{problem.text}</div>
          {error?.kind === 'models'
            ? <button onClick={() => window.location.reload()} style={lineButton}>โหลดหน้าใหม่</button>
            : <button onClick={() => void start()} style={lineButton}>ลองใหม่</button>}
        </div>
      )}

      {registered && (
        <button onClick={onUsePhone} disabled={phoneBusy} style={{ ...lineButton, opacity: phoneBusy ? 0.6 : 1 }}>{phoneBusy ? 'กำลังสร้าง QR...' : 'ใช้มือถือยืนยันแทน'}</button>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function StaffClient() {
  // ── Phase ──
  const [phase, setPhase] = useState<Phase>('select')

  // ── Staff data ──
  const [staffList,  setStaffList]  = useState<StaffEntry[]>([])
  const [todayMap,   setTodayMap]   = useState<Record<string, TodayRecord>>({})
  const [loading,    setLoading]    = useState(true)

  // ── PIN ──
  const [selected, setSelected] = useState<StaffEntry | null>(null)
  const [pin,      setPin]      = useState('')
  const [pinErr,   setPinErr]   = useState('')
  const [pinLock,  setPinLock]  = useState<PinLock | null>(null)
  const [nowMs,    setNowMs]    = useState(() => Date.now())
  const { role: shopRole } = useShop(true)

  // ── Clock in / out: a one-time code for either device (084) ──
  const [action,     setAction]     = useState<ClockAction>('in')
  const [noCamera,   setNoCamera]   = useState(false)
  const [byPhone,    setByPhone]    = useState(false)
  const [live,       setLive]       = useState<LiveCode | null>(null)
  const [result,     setResult]     = useState<{ n: number; value: KioskResult; again: boolean } | null>(null)
  const [photoBlob,  setPhotoBlob]  = useState<Blob | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errMsg,     setErrMsg]     = useState('')
  const [clockedIn,  setClockedIn]  = useState('')  // time shown on the dashboard
  // one per person on screen: replaced (and its requests cancelled) when they leave, so an answer that
  // arrives later can neither pull the kiosk back into their flow nor still be sent
  const flow = useRef(new AbortController())
  // true once any clock_code_submit of this person's turn has gone out, until they leave: a later timeout then says
  // "unknown", even when that send was answered (cautious: an earlier lost answer could still have recorded a time)
  const sent = useRef(false)
  const newFlow = useCallback(() => { flow.current.abort(); flow.current = new AbortController(); sent.current = false }, [])
  const [loadErr,    setLoadErr]    = useState<{ msg: string; next: string } | null>(null)

  // ── Load staff ──
  const loadData = useCallback(async () => {
    setLoading(true); setLoadErr(null)
    try {
      const [{ data: allStaff, error: e1 }, { data: todayData, error: e2 }] = await Promise.all([
        authClient.rpc('get_kiosk_staff'),
        authClient.rpc('get_staff_today_status'),
      ])
      const listErr = e1 ?? e2
      if (listErr) { setLoadErr({ msg: `โหลดรายชื่อพนักงานไม่ได้ (${kioskErrText(listErr)})`, next: NET_HINT }); return }
      type StaffRow = Omit<StaffEntry, 'face_descriptor'> & { face_descriptor: unknown }
      const list: StaffEntry[] = ((allStaff ?? []) as StaffRow[]).map(s => ({
        id: s.id, name: s.name, name_th: s.name_th ?? null,
        avatar_url: s.avatar_url ?? null, scheduled_start_time: s.scheduled_start_time ?? null,
        face_descriptor: Array.isArray(s.face_descriptor) ? s.face_descriptor : null,
      }))
      setStaffList(list)

      setTodayMap(toTodayMap(todayData))
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void loadData() }, [loadData])

  const { status: gpsStatus, fix: gpsFix, start: startGps, stop: stopGps } = useGps()
  const goodFix = gpsFix !== null && gpsFix.accuracy <= MAX_GPS_ERROR_M
  useEffect(() => {
    if (phase !== 'action') return
    startGps()
    return stopGps
  }, [phase, startGps, stopGps])

  const goHome = useCallback(() => {
    newFlow()
    setPhase('select'); setSelected(null); setPin(''); setLive(null); setResult(null); setPhotoBlob(null); setSubmitting(false)
    void loadData()
  }, [loadData, newFlow])
  // stable: the leave form's own timer would restart on every render of this page otherwise
  const backToDashboard = useCallback(() => setPhase('dashboard'), [])
  const showResult = useCallback((value: KioskResult, again: boolean) => {
    setResult(prev => ({ n: (prev?.n ?? 0) + 1, value, again })); setPhase('result')
  }, [])
  // a save still waiting at the limit: the person is told, and the answer that comes later is dropped
  const giveUpSave = useCallback((sending: boolean) => {
    newFlow()
    setSubmitting(false); setPin(''); setPhotoBlob(null)
    showResult(sending ? SAVE_TIMEOUT_UNKNOWN : SAVE_TIMEOUT_NOT_SAVED, false)
  }, [newFlow, showResult])
  useEffect(() => {
    if (submitting) return
    if (phase !== 'face_verify' && phase !== 'action' && phase !== 'qr' && phase !== 'dashboard' && phase !== 'leave_request') return
    let id = setTimeout(goHome, IDLE_HOME_MS)
    // screens that still hold the PIN keep a fixed limit; after the clock-in (PIN cleared) a touch means the
    // person is still there, e.g. filling in a leave request
    if (phase !== 'dashboard' && phase !== 'leave_request') return () => clearTimeout(id)
    const touched = () => { clearTimeout(id); id = setTimeout(goHome, IDLE_HOME_MS) }
    window.addEventListener('pointerdown', touched)
    window.addEventListener('keydown', touched)
    return () => { clearTimeout(id); window.removeEventListener('pointerdown', touched); window.removeEventListener('keydown', touched) }
  }, [phase, live, submitting, goHome])
  // a save in flight is limited on any screen (a no-camera device makes its code from the PIN screen, a retry from
  // the result); counted from when it started, whatever screen it moves through
  useEffect(() => {
    if (!submitting) return
    const id = setTimeout(() => giveUpSave(sent.current), IDLE_HOME_MS)
    return () => clearTimeout(id)
  }, [submitting, giveUpSave])

  // ── One-time code ──
  async function startQr(staff: StaffEntry, act: ClockAction, code: string) {
    const me = flow.current
    setSubmitting(true)
    const r = await newCode(staff, act, code, me.signal)
    if (me !== flow.current) return
    setSubmitting(false)
    if ('lockSeconds' in r) { lockPin(staff.id, r.lockSeconds); return }
    setByPhone(true)
    if ('message' in r) showResult({ message: r.message }, r.again)
    else if ('code' in r) { setLive({ ...r.code, action: act, until: Date.now() + r.code.seconds_left * 1000 }); setPhase('qr') }
  }
  const qrDone = useCallback((outcome: ClockOutcome | 'expired') => {
    showResult(outcome, outcome === 'expired' || outcome.result === 'out_of_range' || outcome.result === 'gps_inaccurate')
  }, [showResult])

  // ── Submit from this device's own camera ──
  async function submitAction() {
    if (!selected || !photoBlob || !gpsFix || !goodFix) return
    const me = flow.current
    setSubmitting(true); setErrMsg('')
    const r = await newCode(selected, action, pin, me.signal)
    if (me !== flow.current) return
    if (!('code' in r)) { setSubmitting(false); if ('message' in r) setErrMsg(r.message); else lockPin(selected.id, r.lockSeconds); return }
    let answer = await submitClock(authClient, r.code, photoBlob, gpsFix, { signal: me.signal, onSend: () => { sent.current = true } })
    if ('refused' in answer && answer.refused === 'CODE_USED') {
      // nobody else has this code: a lost answer made the browser send it twice, so ask what the first one did
      const { data, error } = await authClient.rpc('clock_code_status', { p_id: r.code.id }).abortSignal(me.signal)
      answer = error ? { error } : { outcome: data as ClockOutcome }
    }
    if (me !== flow.current) return
    setSubmitting(false)
    if ('error' in answer) { setErrMsg(clockErrText(answer.error)); return }
    if ('refused' in answer) { setErrMsg(answer.refused === 'PHOTO_MISSING' ? 'ส่งรูปไม่สำเร็จ ยังไม่ได้ลงเวลา กดอีกครั้ง' : `บันทึกเวลาไม่สำเร็จ (${answer.refused}) กดอีกครั้ง`); return }
    const { outcome } = answer
    if (outcome.result === 'ok' && outcome.action === 'in') {
      setClockedIn(fmtTime(outcome.time))
      // a staff member who walks away from the dashboard must not leave a usable PIN behind
      setPin('')
      setPhase('dashboard')
      void loadData()
      return
    }
    setByPhone(false)
    showResult(outcome, outcome.result === 'out_of_range' || outcome.result === 'gps_inaccurate')
  }

  // ── Select → PIN ──
  function selectStaff(s: StaffEntry) { newFlow(); setSelected(s); setPin(''); setPinErr(''); setPhase('pin') }
  const lockLeft = pinLock && selected && pinLock.staffId === selected.id ? Math.max(0, Math.ceil((pinLock.until - nowMs) / 1000)) : 0
  useEffect(() => {
    if (!pinLock) return
    const id = setInterval(() => {
      const t = Date.now()
      setNowMs(t)
      if (t >= pinLock.until) setPinLock(null)
    }, 1000)
    return () => clearInterval(id)
  }, [pinLock])
  // shows the lock box with its countdown on the PIN screen; false = not a lock
  function lockPin(staffId: string, seconds: number | null | undefined): boolean {
    if (!seconds || seconds <= 0) return false
    const t = Date.now()
    setNowMs(t); setPinLock({ staffId, until: t + Math.ceil(seconds) * 1000 })
    setPin(''); setPinErr(''); setErrMsg(''); setPhase('pin')
    return true
  }
  function lockFromError(staffId: string, error: { message: string; details?: string | null }): boolean {
    return lockPin(staffId, pinLockedSeconds(error))
  }
  function pressPin(k: string) {
    if (lockLeft > 0) return
    if (pin.length >= 4) return  // being checked: the later steps send this PIN again
    setPinErr('')
    if (k === '⌫') { setPin(p => p.slice(0, -1)); return }
    const next = pin + k; setPin(next); if (next.length >= 4) void verifyPin(next)
  }
  async function verifyPin(code: string) {
    if (!selected) return
    const staff = selected
    const me = flow.current
    const limit = setTimeout(() => {
      if (me !== flow.current) return
      newFlow(); setPin(''); setPinErr(PIN_SLOW_TEXT)
    }, PIN_CHECK_MS)
    let next: { act: ClockAction; camera: boolean } | null
    try { next = await checkPin(staff, code, me) } finally { clearTimeout(limit) }
    if (!next || me !== flow.current) return
    setNoCamera(!next.camera)
    if (next.camera) setPhase('face_verify')
    else await startQr(staff, next.act, code)
  }
  // null = stop here (wrong PIN, lock, error shown, or the person left)
  async function checkPin(staff: StaffEntry, code: string, me: AbortController): Promise<{ act: ClockAction; camera: boolean } | null> {
    const clearPinAfter = (ms: number) => setTimeout(() => { if (me === flow.current) { setPin(''); setPinErr('') } }, ms)
    const { data, error } = await authClient.rpc('verify_staff_pin', { p_staff_id: staff.id, p_pin: code }).abortSignal(me.signal)
    if (me !== flow.current) return null
    if (error) {
      if (lockFromError(staff.id, error)) return null
      setPinErr('ตรวจ PIN ไม่ได้: ' + kioskErrText(error)); clearPinAfter(2500); return null
    }
    const r = data as { ok: boolean; locked_seconds: number } | null
    if (!r?.ok && lockPin(staff.id, r?.locked_seconds)) return null
    if (!r?.ok) { setPinErr('PIN ไม่ถูกต้อง'); clearPinAfter(900); return null }
    // asked again: the list on screen can be from yesterday, or from before a clock-in finished on a phone
    const { data: rows, error: todayError } = await authClient.rpc('get_staff_today_status').abortSignal(me.signal)
    if (me !== flow.current) return null
    if (todayError) { setPinErr('ดูสถานะวันนี้ไม่ได้: ' + kioskErrText(todayError)); clearPinAfter(2500); return null }
    const fresh = toTodayMap(rows)
    setTodayMap(fresh)
    const act: ClockAction = fresh[staff.id]?.clock_in ? 'out' : 'in'
    setAction(act); setPhotoBlob(null); setErrMsg('')
    // a device that cannot list its cameras still clocks in: the phone QR needs no camera here
    const camera = await hasCamera().catch((e: unknown) => { console.warn('[staff] camera check failed, using phone QR:', e); return false })
    if (me !== flow.current) return null
    return { act, camera }
  }

  function StatusBadge({ staffId }: { staffId: string }) {
    const t = todayMap[staffId]
    if (!t?.clock_in) return <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', padding: '2px 7px', borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.05)' }}>ยังไม่ลงชื่อ</span>
    if (!t.clock_out) return <span style={{ fontSize: 10, color: GREEN, padding: '2px 7px', borderRadius: 99, backgroundColor: `${GREEN}18` }}>ออนดิวตี้</span>
    return <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', padding: '2px 7px', borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.05)' }}>ออกแล้ว</span>
  }

  // ─── Render ───────────────────────────────────────────────────────────────────

  return (
    <div style={{ minHeight: '100vh', backgroundColor: BLACK, color: '#fff',
      fontFamily: 'var(--font-body, Inter, sans-serif)', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>

      {/* Header */}
      <div style={{ width: '100%', maxWidth: 900, padding: '24px 24px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 900, fontSize: 22, color: '#fff', letterSpacing: '-0.5px' }}>ALAN</div>
          <div style={{ fontSize: 10, color: GOLD, letterSpacing: '4px', textTransform: 'uppercase' }}>จอลงเวลา</div>
        </div>
        {/* the back office is for owner / manager; the shop devices run on the cashier account */}
        {(shopRole === 'owner' || shopRole === 'manager') && (
          <a href="/cafe" style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', textDecoration: 'none' }}>← ภาพรวมวันนี้</a>
        )}
      </div>

      {/* ── PHASE: select ── */}
      {phase === 'select' && (
        <div style={{ width: '100%', maxWidth: 900, padding: '32px 24px' }}>
          <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 24 }}>เลือกชื่อพนักงาน</div>
          {loading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14 }}>
              {Array.from({ length: 6 }).map((_, i) => <div key={i} style={{ height: 110, borderRadius: 14, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)}
            </div>
          ) : loadErr ? (
            <div style={{ padding: 20, borderRadius: 12, backgroundColor: `${RED}10`, border: `1px solid ${RED}44`, textAlign: 'center' }}>
              <div style={{ color: RED, fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{loadErr.msg}</div>
              <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 12 }}>{loadErr.next}</div>
              <button onClick={() => void loadData()} style={{ minHeight: 44, padding: '9px 24px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}10`, color: GOLD, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>ลองใหม่</button>
            </div>
          ) : staffList.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>ยังไม่มีรายชื่อพนักงาน เจ้าของร้านหรือผู้จัดการเพิ่มได้ที่หลังบ้าน: พนักงานและ PIN</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14 }}>
              {staffList.map(s => (
                <button key={s.id} onClick={() => selectStaff(s)}
                  style={{ backgroundColor: CARD, border: `1px solid ${BORDER}`, borderRadius: 14, padding: '16px 12px', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, transition: 'all .15s' }}
                  onMouseEnter={e => (e.currentTarget.style.borderColor = GOLD)}
                  onMouseLeave={e => (e.currentTarget.style.borderColor = BORDER)}>
                  <Avatar name={s.name} url={s.avatar_url} size={52} />
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{staffLabel(s)}</div>
                    <div style={{ marginTop: 5 }}><StatusBadge staffId={s.id} /></div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── PHASE: pin ── */}
      {phase === 'pin' && selected && (
        <div style={{ width: '100%', maxWidth: 380, padding: '36px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
          <button onClick={goHome} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 13 }}>← กลับ</button>
          <Avatar name={selected.name} url={selected.avatar_url} size={80} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{staffLabel(selected)}</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 4 }}>กรอก PIN ของคุณ</div>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} style={{ width: 16, height: 16, borderRadius: '50%', backgroundColor: pin.length > i ? GOLD : 'rgba(255,255,255,0.12)', transition: 'background-color .15s' }} />
            ))}
          </div>
          {lockLeft > 0 ? (
            <div role="alert" style={{ width: '100%', padding: '12px 14px', borderRadius: 10, backgroundColor: `${RED}0f`, border: `1px solid ${RED}44`, textAlign: 'center' }}>
              <div style={{ color: RED, fontSize: 14, fontWeight: 600 }}>{LOCK_TEXT}</div>
              <div style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: 4 }}>
                ลองใหม่ใน <b style={{ color: '#fff', fontSize: 18, fontVariantNumeric: 'tabular-nums', margin: '0 2px' }}>{fmtCountdown(lockLeft)}</b>
              </div>
            </div>
          ) : pinErr ? <div style={{ color: RED, fontSize: 13, fontWeight: 600 }}>{pinErr}</div>
            : pin.length === 4 && <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, color: GOLD, fontSize: 13 }}><Spinner />{submitting ? 'กำลังสร้าง QR...' : 'กำลังตรวจ PIN...'}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 11, width: '100%', opacity: lockLeft > 0 ? 0.3 : 1 }}>
            {['1','2','3','4','5','6','7','8','9','','0','⌫'].map((k, i) => (
              <button key={i} onClick={() => k && pressPin(k)} disabled={!k || lockLeft > 0}
                style={{ height: 62, borderRadius: 11, border: `1px solid ${BORDER}`, cursor: k && lockLeft === 0 ? 'pointer' : 'default',
                  backgroundColor: k === '⌫' ? 'rgba(255,77,77,0.08)' : CARD,
                  color: k === '⌫' ? RED : '#fff', fontSize: k === '⌫' ? 20 : 22, fontWeight: 600,
                  opacity: k ? 1 : 0, transition: 'all .1s' }}>
                {k}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── PHASE: face_verify ── */}
      {phase === 'face_verify' && selected && (
        <FaceVerify
          staff={selected}
          onPass={blob => { setPhotoBlob(blob); setPhase('action') }}
          onBack={goHome}
          onUsePhone={() => void startQr(selected, action, pin)}
          phoneBusy={submitting}
        />
      )}

      {/* ── PHASE: qr / result ── */}
      {phase === 'qr' && selected && live && (
        <ClockQr name={selected.name} label={staffLabel(selected)} avatarUrl={selected.avatar_url} noCamera={noCamera} live={live} onBack={goHome} onDone={qrDone} />
      )}
      {phase === 'result' && selected && result && (
        <ClockResult key={result.n} label={staffLabel(selected)} result={result.value} byPhone={byPhone} busy={submitting}
          onAgain={result.again ? () => void startQr(selected, action, pin) : null} onHome={goHome} />
      )}

      {/* ── PHASE: action ── */}
      {phase === 'action' && selected && (
        <div style={{ width: '100%', maxWidth: 460, padding: '36px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <button onClick={goHome} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 13 }}>← กลับ</button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 18px', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${BORDER}` }}>
            <Avatar name={selected.name} url={selected.avatar_url} size={52} />
            <div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{staffLabel(selected)}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>
                {actionLabel(action)} — {new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>

          <div style={{ padding: '12px 16px', backgroundColor: CARD, borderRadius: 10, border: `1px solid ${BORDER}`, fontSize: 13, color: GREEN }}>✓ ใบหน้าตรงกัน</div>

          <div role="status" style={{ padding: '12px 16px', backgroundColor: CARD, borderRadius: 10, border: `1px solid ${BORDER}`, fontSize: 13, lineHeight: 1.6,
            color: goodFix ? GREEN : gpsStatus === 'loading' ? GOLD : ORANGE }}>
            {gpsStatus === 'denied' ? GPS_DENIED_TEXT
              : gpsStatus === 'unavailable' ? GPS_UNAVAILABLE_TEXT
              : !gpsFix ? 'กำลังระบุตำแหน่ง...'
              : goodFix ? `✓ ได้ตำแหน่งแล้ว · แม่นยำประมาณ ${fmtDistance(Math.round(gpsFix.accuracy))}`
              : `ตำแหน่งยังไม่ชัด คลาดเคลื่อนได้ถึง ${fmtDistance(Math.round(gpsFix.accuracy))} (ต้องไม่เกิน 100 เมตร) คอมมักไม่มี GPS ในตัว ให้ใช้มือถือยืนยันแทน`}
            {(gpsStatus === 'denied' || gpsStatus === 'unavailable' || (gpsFix && !goodFix)) && (
              <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button onClick={startGps} style={lineButton}>ลองใหม่</button>
                <button onClick={() => void startQr(selected, action, pin)} disabled={submitting} style={lineButton}>ใช้มือถือยืนยันแทน</button>
              </div>
            )}
          </div>

          {errMsg && <div style={{ color: RED, fontSize: 13 }}>{errMsg}</div>}

          <button onClick={() => void submitAction()} disabled={submitting || !goodFix}
            style={{ padding: 18, borderRadius: 14, border: 'none', cursor: 'pointer', fontSize: 18, fontWeight: 800,
              backgroundColor: action === 'in' ? GREEN : ORANGE, color: '#fff',
              opacity: submitting || !goodFix ? 0.6 : 1, transition: 'all .15s' }}>
            {submitting ? 'กำลังบันทึก...' : `✓ ${actionLabel(action)}`}
          </button>
        </div>
      )}

      {/* ── PHASE: dashboard ── */}
      {phase === 'dashboard' && selected && (
        <div style={{ width: '100%', maxWidth: 480, padding: '28px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Logout */}
          <button onClick={goHome}
            style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 12 }}>
            ← ออกจากระบบ
          </button>

          {/* Profile card */}
          <div style={{ padding: '20px 20px', borderRadius: 16, backgroundColor: CARD, border: `1px solid ${GOLD}33`, display: 'flex', alignItems: 'center', gap: 18 }}>
            <Avatar name={selected.name} url={selected.avatar_url} size={64} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{staffLabel(selected)}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <span style={{ fontSize: 11, padding: '3px 10px', borderRadius: 99, backgroundColor: `${GREEN}18`, color: GREEN, fontWeight: 600 }}>● ออนดิวตี้</span>
                <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>เข้างาน {clockedIn}</span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
            <button onClick={() => setPhase('leave_request')}
              style={{ padding: '18px 16px', borderRadius: 14, border: `1px solid ${BORDER}`, backgroundColor: CARD, color: '#fff', cursor: 'pointer', fontSize: 15, fontWeight: 700, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 30 }}>📅</span>
              ขอลา
            </button>
          </div>

          {/* Clock-out button */}
          {(() => {
            const rec = todayMap[selected.id]
            if (rec?.clock_in && !rec?.clock_out) return (
              <button onClick={() => selectStaff(selected)}
                style={{ padding: '16px', borderRadius: 14, border: 'none', backgroundColor: ORANGE, color: '#fff', cursor: 'pointer', fontSize: 16, fontWeight: 800 }}>
                🚪 ออกงาน
              </button>
            )
            return null
          })()}
        </div>
      )}

      {/* ── PHASE: leave_request ── */}
      {phase === 'leave_request' && selected && (
        <LeaveRequestForm selected={selected} onBack={backToDashboard} />
      )}

      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}@keyframes fadeIn{from{opacity:0}to{opacity:1}}`}</style>
    </div>
  )
}

// ─── Leave Request Form ────────────────────────────────────────────────────────

function LeaveRequestForm({ selected, onBack }: { selected: StaffEntry; onBack: () => void }) {
  const [leaveType, setLeaveType] = useState<'sick' | 'personal' | 'vacation'>('sick')
  const [startDate, setStartDate] = useState('')
  const [endDate,   setEndDate]   = useState('')
  const [reason,    setReason]    = useState('')
  const [saving,    setSaving]    = useState(false)
  const [msg,       setMsg]       = useState('')
  const [done,      setDone]      = useState(false)

  async function submit() {
    if (!startDate || !endDate) { setMsg('กรุณาเลือกวันที่เริ่มต้นและสิ้นสุด'); return }
    if (endDate < startDate) { setMsg('วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น'); return }
    setSaving(true); setMsg('')
    const limit = new AbortController()
    const timer = setTimeout(() => limit.abort(), LEAVE_SEND_MS)
    // no .select(): the cashier account may add leave but not read it back (082)
    const { error } = await authClient.from('leave_requests').insert({
      staff_id:   selected.id,
      leave_type: leaveType,
      start_date: startDate,
      end_date:   endDate,
      reason:     reason || null,
      status:     'pending',
    }).abortSignal(limit.signal)
    clearTimeout(timer)
    setSaving(false)
    if (error) { setMsg(limit.signal.aborted ? LEAVE_SLOW_TEXT : `ส่งคำขอลาไม่สำเร็จ: ${kioskErrText(error)}`); return }
    setDone(true)
  }
  // owned by the form: gone with it, so a send that finishes after the person left cannot open a dashboard
  useEffect(() => {
    if (!done) return
    const id = setTimeout(onBack, 2200)
    return () => clearTimeout(id)
  }, [done, onBack])

  return (
    <div style={{ width: '100%', maxWidth: 460, padding: '36px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <button onClick={onBack} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 13 }}>← กลับ</button>
      <div style={{ fontSize: 18, fontWeight: 800 }}>📅 ขอลา</div>
      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>โดย {staffLabel(selected)}</div>

      {done ? (
        <div style={{ padding: '16px 18px', borderRadius: 12, backgroundColor: `${GREEN}10`, border: `1px solid ${GREEN}33`, color: GREEN, fontSize: 14, fontWeight: 700 }}>
          ✓ ส่งคำขอลาสำเร็จ — กำลังกลับ...
        </div>
      ) : (
        <>
          {/* Leave type */}
          <div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 8 }}>ประเภทการลา</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {(['sick', 'personal', 'vacation'] as const).map(t => {
                const lbl = t === 'sick' ? 'ลาป่วย' : t === 'personal' ? 'ลากิจ' : 'ลาพักร้อน'
                const on  = leaveType === t
                return (
                  <button key={t} onClick={() => setLeaveType(t)} style={{
                    flex: 1, padding: '11px 0', borderRadius: 10,
                    border: `1px solid ${on ? GOLD : BORDER}`,
                    backgroundColor: on ? `${GOLD}18` : CARD,
                    color: on ? GOLD : 'rgba(255,255,255,0.55)',
                    fontSize: 13, fontWeight: on ? 700 : 400, cursor: 'pointer',
                  }}>{lbl}</button>
                )
              })}
            </div>
          </div>

          {/* Date range */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 4 }}>วันเริ่มต้น</div>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                style={{ width: '100%', padding: '11px 12px', borderRadius: 9, border: `1px solid ${BORDER}`, backgroundColor: '#0f0f0f', color: '#fff', fontSize: 14, boxSizing: 'border-box' }} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 4 }}>วันสิ้นสุด</div>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
                style={{ width: '100%', padding: '11px 12px', borderRadius: 9, border: `1px solid ${BORDER}`, backgroundColor: '#0f0f0f', color: '#fff', fontSize: 14, boxSizing: 'border-box' }} />
            </div>
          </div>

          {/* Reason */}
          <div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginBottom: 4 }}>เหตุผล (ไม่บังคับ)</div>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3}
              placeholder="ระบุเหตุผล..."
              style={{ width: '100%', padding: '10px 12px', borderRadius: 9, border: `1px solid ${BORDER}`, backgroundColor: '#0f0f0f', color: '#fff', fontSize: 14, resize: 'vertical' as const, boxSizing: 'border-box' as const }} />
          </div>

          {msg && <div style={{ color: RED, fontSize: 13 }}>{msg}</div>}

          <button onClick={() => void submit()} disabled={saving}
            style={{ padding: '14px', borderRadius: 12, border: 'none', backgroundColor: GOLD, color: '#000', fontSize: 15, fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.6 : 1 }}>
            {saving ? 'กำลังส่ง...' : '✓ ยืนยันการขอลา'}
          </button>
        </>
      )}
    </div>
  )
}
