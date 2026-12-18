import { useEffect, useMemo, useState } from 'react'
import { authClient, isNetworkError } from '@/lib/supabase-auth'
import { qrMatrix } from '@/lib/qr'
import { actionLabel, fmtCountdown, fmtDistance, fmtTime, outcomeText, type ClockAction, type ClockCode, type ClockOutcome } from '@/lib/clock-verify'
import { Avatar, GOLD, ReasonBox, ResultIcon, goldButton, lineButton, useSecondsLeft } from './shared'

const CARD_BG = '#141414'
const LINE = 'rgba(255,255,255,0.09)'
const CODE_SECONDS = 120
const POLL_MS = 2000

export type LiveCode = ClockCode & { action: ClockAction; until: number }

function QrImage({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const m = qrMatrix(text)
    return { size: m.length, path: m.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('') }
  }, [text])
  // 4 white modules around the code, as scanners expect
  return (
    <svg role="img" aria-label="QR สำหรับสแกนด้วยมือถือ" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges"
      style={{ display: 'block', width: '100%', height: 'auto', backgroundColor: '#fff', borderRadius: 14 }}>
      <path d={path} fill="#000" />
    </svg>
  )
}

/** Kiosk: shows the QR and asks the server every 2 s whether the phone is done. */
export function ClockQr({ name, label, avatarUrl, noCamera, live, onBack, onDone }: {
  name: string
  label: string
  avatarUrl: string | null
  noCamera: boolean
  live: LiveCode
  onBack: () => void
  onDone: (outcome: ClockOutcome | 'expired') => void
}) {
  const left = useSecondsLeft(live.until)
  const [pollErr, setPollErr] = useState('')

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const ask = async () => {
      const { data, error } = await authClient.rpc('clock_code_status', { p_id: live.id })
      if (stopped) return
      if (error) setPollErr(isNetworkError(error) ? 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด กำลังลองใหม่...' : `เช็กผลไม่ได้ กำลังลองใหม่... (${error.message})`)
      else {
        setPollErr('')
        if (data.state === 'done') { onDone(data as ClockOutcome); return }
        if (data.state === 'expired') { onDone('expired'); return }
      }
      timer = setTimeout(() => void ask(), POLL_MS)
    }
    timer = setTimeout(() => void ask(), POLL_MS)
    return () => { stopped = true; clearTimeout(timer) }
  }, [live.id, onDone])

  return (
    <div className="clock-wrap">
      <style>{`
        .clock-wrap{flex:1;width:100%;display:flex;align-items:center;justify-content:center;padding:20px 40px 40px}
        .clock-card{width:100%;max-width:880px;display:grid;grid-template-columns:1fr 360px;gap:40px;align-items:center;background:${CARD_BG};border:1px solid ${LINE};border-radius:18px;padding:36px 40px}
        .clock-card h1{font-size:26px;line-height:1.35;font-weight:700;margin:0}
        @media (max-width:820px){
          .clock-wrap{padding:16px;align-items:flex-start}
          .clock-card{grid-template-columns:1fr;gap:24px;padding:24px 20px}
          .clock-card h1{font-size:22px}
          .clock-qr{order:-1;width:100%;max-width:300px;margin:0 auto}
        }`}</style>
      <div className="clock-card">
        <div>
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13, padding: 0 }}>← กลับ</button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '18px 0 22px' }}>
            <Avatar name={name} url={avatarUrl} size={52} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{label}</div>
              <span style={{ display: 'inline-block', fontSize: 12, padding: '3px 10px', borderRadius: 99, backgroundColor: `${GOLD}1f`, color: GOLD, marginTop: 4 }}>ลงเวลา{actionLabel(live.action)}</span>
            </div>
          </div>
          <h1>{noCamera && <>เครื่องนี้ไม่มีกล้อง<br /></>}ใช้มือถือของคุณยืนยันตัวตน</h1>
          <ol style={{ listStyle: 'none', margin: '22px 0 0', padding: 0, display: 'grid', gap: 14 }}>
            {['เปิดกล้องมือถือ แล้วสแกน QR บนจอนี้', 'กดอนุญาตให้ใช้กล้องและตำแหน่ง', 'มองกล้อง กะพริบตา 2 ครั้ง ต้องยืนอยู่ในร้าน'].map((t, i) => (
              <li key={t} style={{ display: 'flex', gap: 12, fontSize: 15, lineHeight: 1.7, color: 'rgba(255,255,255,0.85)' }}>
                <span style={{ flex: 'none', width: 26, height: 26, borderRadius: '50%', border: `1px solid ${GOLD}`, color: GOLD, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 26, padding: '12px 16px', borderRadius: 10, backgroundColor: `${GOLD}12`, border: `1px solid ${GOLD}33`, color: pollErr ? '#ffb3b3' : GOLD, fontSize: 14 }}>
            <span style={{ flex: 'none', width: 9, height: 9, borderRadius: '50%', backgroundColor: GOLD, boxShadow: `0 0 0 4px ${GOLD}33` }} />
            {pollErr || 'รอการยืนยันจากมือถือ... หน้านี้จะเปลี่ยนเองเมื่อเสร็จ'}
          </div>
        </div>
        <div className="clock-qr">
          <QrImage text={`${window.location.origin}/staff/verify/${live.code}`} />
          <div style={{ marginTop: 14, textAlign: 'center' }}>
            <div style={{ fontSize: 30, fontWeight: 700, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>{fmtCountdown(left)}</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>QR นี้ใช้ได้ครั้งเดียว หมดอายุใน 2 นาที</div>
            <div style={{ height: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 8, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${(left / CODE_SECONDS) * 100}%`, backgroundColor: GOLD, transition: 'width .5s linear' }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// the shop device goes back to the name list by itself, so the PIN kept for "start again" is not left on screen
const HOME_AFTER_OK_S = 3
const HOME_AFTER_FAIL_S = 60

export type KioskResult = ClockOutcome | 'expired' | { message: string; title?: string }

/** Kiosk: how it ended. */
export function ClockResult({ label, result, byPhone, busy, onAgain, onHome }: {
  label: string
  result: KioskResult
  byPhone: boolean
  busy: boolean
  onAgain: (() => void) | null
  onHome: () => void
}) {
  const ok = typeof result === 'object' && 'result' in result && result.result === 'ok' ? result : null
  const [until] = useState(() => Date.now() + (ok ? HOME_AFTER_OK_S : HOME_AFTER_FAIL_S) * 1000)
  const left = useSecondsLeft(until)
  // a retry in flight is the kiosk's to time out (StaffClient's save limit), not this countdown's
  useEffect(() => { if (left === 0 && !busy) onHome() }, [left, busy, onHome])

  let title = 'ยังลงเวลาไม่ได้', reason = ''
  if (result === 'expired') {
    title = 'QR หมดอายุแล้ว'
    reason = 'ไม่ได้ยืนยันจากมือถือภายใน 2 นาที ยังไม่ได้ลงเวลา กด "สร้าง QR ใหม่" แล้วสแกนอีกครั้ง'
  } else if ('message' in result) {
    reason = result.message
    if (result.title) title = result.title
  }
  else if (ok) title = `ลงเวลา${actionLabel(ok.action)}แล้ว`
  else ({ title, reason } = outcomeText(result, byPhone ? 'มือถือ' : 'เครื่องนี้'))

  const facts = ok ? [
    [fmtTime(ok.time), `เวลา${actionLabel(ok.action)}`],
    [fmtDistance(ok.distance_m ?? 0, 'ม.'), 'ห่างจากร้าน'],
    ok.hours_worked === null ? ['ผ่าน', 'ใบหน้าตรงกัน'] : [`${ok.hours_worked.toFixed(1)} ชม.`, 'เวลาทำงานวันนี้'],
  ] : []
  return (
    <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 560, textAlign: 'center', backgroundColor: CARD_BG, border: `1px solid ${LINE}`, borderRadius: 18, padding: 'clamp(28px, 6vw, 44px) clamp(20px, 5vw, 40px)' }}>
        <ResultIcon ok={!!ok} />
        <h1 style={{ fontSize: 28, lineHeight: 1.35, fontWeight: 700, margin: 0 }}>{title}</h1>
        <p style={{ margin: '8px 0 0', fontSize: 16, color: 'rgba(255,255,255,0.6)' }}>{label}</p>
        {ok ? (
          <>
            <div style={{ marginTop: 24, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {facts.map(([value, what]) => (
                <div key={what} style={{ backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '12px 8px' }}>
                  <b style={{ display: 'block', fontSize: 20 }}>{value}</b>
                  <small style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>{what}</small>
                </div>
              ))}
            </div>
            <p style={{ margin: '22px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>{byPhone && 'ยืนยันด้วยมือถือ · '}กลับหน้าแรกใน {left} วินาที</p>
          </>
        ) : (
          <>
            <ReasonBox>{reason}</ReasonBox>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 24 }}>
              {onAgain && <button onClick={onAgain} disabled={busy} style={{ ...goldButton, opacity: busy ? 0.6 : 1 }}>{busy ? 'กำลังสร้าง QR...' : result === 'expired' ? 'สร้าง QR ใหม่' : byPhone ? 'เริ่มใหม่' : 'ใช้มือถือยืนยันแทน'}</button>}
              <button onClick={onHome} style={lineButton}>กลับหน้าแรก</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
