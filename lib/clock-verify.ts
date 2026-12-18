import type { SupabaseClient } from '@supabase/supabase-js'
import type { GpsFix } from '@/lib/use-gps'

// Clock in / out with a one-time code (migration 084). The server decides; this file only sends and words it.

export type ClockAction = 'in' | 'out'
export type ClockOutcome = {
  result: 'ok' | 'out_of_range' | 'gps_inaccurate' | 'no_shop_location' | 'refused'
  action: ClockAction
  time: string
  distance_m: number | null
  accuracy_m: number | null
  hours_worked: number | null
}
export type ClockCode = { id: string; code: string; photo_path: string; seconds_left: number }

export const MAX_GPS_ERROR_M = 100

export const actionLabel = (a: ClockAction) => (a === 'in' ? 'เข้างาน' : 'ออกงาน')
export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vientiane' })
}
export function fmtCountdown(sec: number) { return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` }
export function fmtDistance(m: number, unit = 'เมตร') { return m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${m} ${unit}` }

const ASK_OWNER = 'ให้แจ้งเจ้าของร้านแก้เวลาให้'
export const SHOP_LOCATION_TEXT = 'ร้านยังไม่ได้ตั้งตำแหน่งร้าน จึงยังลงเวลาไม่ได้ ให้เจ้าของร้านตั้งที่ /cafe → ตั้งค่า → ตำแหน่งร้าน แล้วเริ่มใหม่'

/** Why no code was given (clock_code_create), or null for an error this screen does not know. */
export function codeRefusalText(error: string | undefined): string | null {
  switch (error) {
    case 'SHOP_LOCATION_MISSING': return SHOP_LOCATION_TEXT
    case 'FACE_NOT_REGISTERED': return 'ยังไม่ได้บันทึกใบหน้า ติดต่อผู้จัดการเพื่อบันทึกใบหน้าก่อนใช้งาน'
    case 'ALREADY_CLOCKED_IN': return 'ลงเวลาเข้างานวันนี้ไปแล้ว'
    case 'ALREADY_CLOCKED_OUT': return 'ลงเวลาออกงานวันนี้ไปแล้ว'
    case 'NOT_CLOCKED_IN': return `ไม่พบการลงเวลาเข้าของวันนี้ ถ้าเข้างานก่อนเที่ยงคืน ${ASK_OWNER}`
    case 'STAFF_INACTIVE': return 'รายชื่อนี้ถูกปิดใช้งานแล้ว ให้แจ้งผู้จัดการ'
    default: return null
  }
}

/** Title and explanation of a clock-in / out that did not go through. */
export function outcomeText(o: ClockOutcome, device: 'มือถือ' | 'เครื่องนี้'): { title: string; reason: string } {
  switch (o.result) {
    case 'out_of_range':
      return { title: 'ยังลงเวลาไม่ได้',
        reason: `${device}อยู่ห่างจากร้าน ${fmtDistance(o.distance_m ?? 0)} (ต้องไม่เกิน 100 เมตร) เดินเข้ามาในร้านแล้วเริ่มใหม่ ถ้ามาถึงแล้วจริง ${ASK_OWNER}` }
    case 'gps_inaccurate':
      return { title: `ตำแหน่ง${device}ยังไม่ชัด`,
        reason: `${o.accuracy_m === null ? `ไม่ได้รับตำแหน่งจาก${device}` : `${device}บอกตำแหน่งคลาดเคลื่อนได้ถึง ${fmtDistance(o.accuracy_m)} (ต้องไม่เกิน 100 เมตร)`} จึงยังลงเวลาไม่ได้ เปิด GPS / ตำแหน่งแบบแม่นยำในมือถือ ออกมาใกล้หน้าต่างหรือประตูร้าน แล้วเริ่มใหม่ ถ้ายังไม่ได้ ${ASK_OWNER}` }
    case 'no_shop_location':
      return { title: 'ยังลงเวลาไม่ได้', reason: SHOP_LOCATION_TEXT }
    default:
      return { title: 'ยังลงเวลาไม่ได้', reason: 'สถานะการลงเวลาของวันนี้เปลี่ยนไประหว่างยืนยัน กลับหน้าแรกแล้วดูสถานะล่าสุด' }
  }
}

export type SubmitAnswer =
  | { outcome: ClockOutcome }
  | { refused: 'CODE_INVALID' | 'CODE_USED' | 'CODE_EXPIRED' | 'PHOTO_MISSING' }
  | { error: { code?: string; message: string } }

/** Uploads the face photo to the code's own path, then asks the server to decide. Safe to call again after `error`. */
export async function submitClock(
  client: SupabaseClient, code: { code: string; photo_path: string }, photo: Blob, fix: GpsFix,
  { signal, onSend }: { signal?: AbortSignal; onSend?: () => void } = {},
): Promise<SubmitAnswer> {
  const up = await client.storage.from('clock-proofs').upload(code.photo_path, photo, { contentType: 'image/jpeg' })
  // not the end: on a second try the photo is already there, and for a dead code the server names the reason
  if (up.error) console.warn('[clock] photo upload:', up.error.message)
  // the upload takes no signal; a cancel during it still stops here, before anything is recorded
  const submit = client.rpc('clock_code_submit', { p_code: code.code, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy })
  // from here the server may record a time even if the answer never comes back
  if (!signal?.aborted) onSend?.()
  const { data, error } = await (signal ? submit.abortSignal(signal) : submit)
  if (error) return { error }
  return data.result ? { outcome: data as ClockOutcome } : { refused: data.error }
}
