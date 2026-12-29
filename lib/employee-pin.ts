import { isNotShopStaff } from './supabase-auth'
import { msg, type Msg } from './pos-i18n'

/** The server reports how long the PIN lock still lasts, in seconds. */
export function pinLocked(seconds: unknown): Msg {
  const s = Math.ceil(Number(seconds)) || 60
  return s < 60 ? msg('errLocked', { n: s }) : msg('errLockedMin', { n: Math.ceil(s / 60) })
}

// A wrong PIN is not an error. An error is a lock, a server refusal or no network,
// and must not read "wrong PIN": the cashier would retry and make the lock longer.
export function pinError(e: { message: string; code?: string; details?: string }): Msg {
  if (isNotShopStaff(e.message)) return msg('errSignedOut')
  if (e.message.includes('PIN_LOCKED')) return pinLocked(e.details)
  return e.code ? msg('errPinCheck', { d: e.message }) : msg('pinNet')
}

export async function hashEmployeePin(pin: string): Promise<string | null> {
  const { authClient } = await import('./supabase-auth')
  const { data, error } = await authClient.rpc('hash_employee_pin', { p_pin: pin })
  if (error) return null
  return data as string
}
