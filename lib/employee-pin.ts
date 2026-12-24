import { isNotShopStaff, NOT_SHOP_STAFF_TEXT } from './supabase-auth'

// the server reports how long the PIN lock still lasts, in seconds
export function pinWaitText(seconds: unknown): string {
  const s = Math.ceil(Number(seconds))
  if (!Number.isFinite(s) || s <= 0) return 'สักครู่'
  return s < 60 ? `${s} วินาที` : `${Math.ceil(s / 60)} นาที`
}

// A wrong PIN is not an error. An error is a lock, a server refusal or no network,
// and must not read "wrong PIN": the cashier would retry and make the lock longer.
export function pinErrorText(e: { message: string; code?: string; details?: string }): string {
  if (isNotShopStaff(e.message)) return NOT_SHOP_STAFF_TEXT
  if (e.message.includes('PIN_LOCKED')) return `ใส่ PIN ผิดหลายครั้ง รอ ${pinWaitText(e.details)} แล้วลองใหม่`
  if (e.code) return `ตรวจ PIN ไม่ได้ ถ่ายรูปหน้านี้ส่งเจ้าของร้าน (${e.message})`
  return 'ตรวจ PIN ไม่ได้เพราะเน็ตหลุด ต่อเน็ตแล้วลองใหม่'
}

export async function hashEmployeePin(pin: string): Promise<string | null> {
  const { authClient } = await import('./supabase-auth')
  const { data, error } = await authClient.rpc('hash_employee_pin', { p_pin: pin })
  if (error) return null
  return data as string
}

// the database takes only the PIN of an employee whose role is manager, not the owner's
export const BAD_MANAGER_PIN = 'PIN ผู้จัดการไม่ถูกต้อง ใช้ได้เฉพาะ PIN ของพนักงานตำแหน่งผู้จัดการ'
