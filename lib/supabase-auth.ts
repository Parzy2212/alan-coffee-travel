import { createClient, type Session } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://fmsdfcsqdpdlppucuptn.supabase.co'
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtc2RmY3NxZHBkbHBwdWN1cHRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIwMTgxNDksImV4cCI6MjA4NzU5NDE0OX0.LQ8kzdNml5HK4m12Mj4fPm2FL8MXc17vDAfrKl6sRS4'

// Auth-enabled client — only used in browser contexts for login/signup/session.
// Kept separate from the public anon client (lib/supabase.ts) which disables
// auth to avoid SSR localStorage issues on public travel pages.
const SESSION_KEY = 'alan_pos_session'

export const authClient = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: SESSION_KEY,
  },
})

// The session this device holds, also when it has expired. supabase-js removes it on sign-out and when the server
// refuses to renew it, but keeps it (and reports "no session") when the server cannot be reached.
export function storedSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null
    return saved?.refresh_token && saved.user ? saved : null
  } catch { return null /* no storage (private mode) or not readable: signed out */ }
}

// supabase-js leaves an expired session it cannot renew on the device and only returns an error: whoever signs out
// with no internet would be signed in again as soon as it is back.
// 'local' = this device only. Without it supabase-js ends every session of the account, also the till's in mid-shift
export async function endSession(): Promise<void> {
  const { error } = await authClient.auth.signOut({ scope: 'local' })
  if (error && storedSession()) localStorage.removeItem(SESSION_KEY)
}

// a lost connection: no code, only the browser's own text (Chrome "Failed to fetch" / "network error"
// while reading the answer, Firefox "NetworkError ...", Safari "Load failed")
export function isNetworkError(error: { code?: string; message: string }): boolean {
  return !error.code && /Failed to fetch|NetworkError|network error|Load failed/i.test(error.message)
}

export const NOT_SHOP_STAFF_TEXT = 'เครื่องนี้ยังไม่ได้เข้าสู่ระบบ หรือบัญชีที่เข้าสู่ระบบไม่ใช่พนักงานของร้าน — เข้าสู่ระบบด้วยบัญชีของร้าน'

// POS functions (083) refuse an account that is not owner / manager / cashier of the shop with NOT_SHOP_STAFF,
// and a device signed out (public key) with "permission denied for function". Matched on the text because
// some of these functions also use 42501 for other refusals (TEST_MODE_OFF, DISCOUNT_NEEDS_PIN ...).
export function isNotShopStaff(message: string): boolean {
  return /NOT_SHOP_STAFF|permission denied for function/.test(message)
}

// 42501 = the database refused the caller (not signed in as the shop owner / manager).
// Neutral on purpose: callers that write say themselves whether a retry could save twice.
export function dbErrorText(error: { code?: string; message: string }): string {
  if (error.code === '42501') return 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ (ต้องเข้าสู่ระบบด้วยบัญชีเจ้าของร้านหรือผู้จัดการ)'
  if (isNetworkError(error)) return 'เชื่อมต่อไม่ได้ อินเทอร์เน็ตอาจหลุด'
  // an error page from the network in between: empty, or HTML
  return !error.message || /^\s*</.test(error.message) ? 'ระบบไม่ตอบตามปกติ ลองอีกครั้ง' : error.message
}
