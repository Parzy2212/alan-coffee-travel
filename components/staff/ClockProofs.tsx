import { useEffect, useState } from 'react'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { actionLabel, fmtDistance, fmtTime, type ClockAction, type ClockOutcome } from '@/lib/clock-verify'
import { BORDER, CARD, GOLD, GREEN, RED } from './shared'

type Proof = {
  id: string; action: ClockAction; used_at: string; result: ClockOutcome['result']; photo_path: string
  lat: number | null; lng: number | null; accuracy_m: number | null; distance_m: number | null
}
const RESULT_LABEL: Record<Proof['result'], string> = {
  ok: 'ผ่าน', out_of_range: 'ไม่ผ่าน: อยู่นอกร้าน', gps_inaccurate: 'ไม่ผ่าน: ตำแหน่งไม่ชัด',
  no_shop_location: 'ไม่ผ่าน: ยังไม่ตั้งตำแหน่งร้าน', refused: 'ไม่ผ่าน: สถานะวันนั้นเปลี่ยนไปแล้ว',
}
const SHOWN = 14
const PHOTO_LINK_SECONDS = 60

/** Owner only (the database refuses everyone else): photo and position of the last clock-in / out tries. */
export function ClockProofs({ staffId }: { staffId: string }) {
  const [rows, setRows] = useState<Proof[] | null>(null)
  const [err, setErr] = useState('')
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void authClient.from('clock_verifications')
      .select('id, action, used_at, result, photo_path, lat, lng, accuracy_m, distance_m')
      .eq('staff_id', staffId).not('used_at', 'is', null).order('used_at', { ascending: false }).limit(SHOWN)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setErr(`โหลดหลักฐานลงเวลาไม่ได้: ${dbErrorText(error)}`)
        else setRows(data as Proof[])
      })
    return () => { cancelled = true }
  }, [staffId])

  async function toggle(p: Proof) {
    if (photo?.id === p.id) { setPhoto(null); return }
    setErr('')
    const { data, error } = await authClient.storage.from('clock-proofs').createSignedUrl(p.photo_path, PHOTO_LINK_SECONDS)
    if (error) { setErr(`เปิดรูปไม่ได้: ${dbErrorText(error)}`); return }
    setPhoto({ id: p.id, url: data.signedUrl })
  }

  return (
    <div style={{ backgroundColor: CARD, borderRadius: 12, padding: '14px 16px', border: `1px solid ${BORDER}` }}>
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginBottom: 10 }}>หลักฐานลงเวลา {SHOWN} ครั้งล่าสุด (เห็นเฉพาะเจ้าของร้าน)</div>
      {err && <div role="alert" style={{ color: RED, fontSize: 12, marginBottom: 8 }}>{err}</div>}
      {rows?.length === 0 && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>ยังไม่มี</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows?.map(p => (
          <div key={p.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
              <span style={{ color: 'rgba(255,255,255,0.7)' }}>
                {new Date(p.used_at).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', timeZone: 'Asia/Vientiane' })} {fmtTime(p.used_at)} · {actionLabel(p.action)}
              </span>
              <span style={{ color: p.result === 'ok' ? GREEN : RED }}>{RESULT_LABEL[p.result]}</span>
              <button onClick={() => void toggle(p)} style={{ marginLeft: 'auto', padding: '4px 12px', borderRadius: 7, border: `1px solid ${GOLD}44`, backgroundColor: `${GOLD}10`, color: GOLD, fontSize: 12, cursor: 'pointer' }}>{photo?.id === p.id ? 'ซ่อนรูป' : 'ดูรูป'}</button>
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 3 }}>
              {p.distance_m !== null && `ห่างร้าน ${fmtDistance(Math.round(p.distance_m))} · `}
              {p.accuracy_m !== null && `GPS คลาดเคลื่อน ±${fmtDistance(Math.round(p.accuracy_m))} · `}
              {p.lat !== null && p.lng !== null ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : 'ไม่มีพิกัด'}
            </div>
            {photo?.id === p.id && <img src={photo.url} alt={`รูปตอนลงเวลา${actionLabel(p.action)}`} style={{ marginTop: 8, maxWidth: '100%', maxHeight: 280, borderRadius: 10, display: 'block' }} />}
          </div>
        ))}
      </div>
    </div>
  )
}
