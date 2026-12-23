import { authClient } from '@/lib/supabase-auth'
import { NETWORK_TIMEOUT_MS } from '@/components/pos/terminal/helpers'

export const REPORT_KINDS = ['print', 'pay', 'cash', 'menu', 'slow', 'other'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

export type PosReport = {
  id: string; shopId: string; kind: ReportKind; canSell: boolean; note: string
  info: Record<string, unknown>; employeeId: string | null; at: string
}

// One storage entry per report, so two POS tabs can never overwrite each other's
const PREFIX = 'pos_report:'

async function send(r: PosReport): Promise<number> {
  const { data, error } = await authClient.rpc('pos_report_submit', {
    p_shop_id: r.shopId, p_id: r.id, p_kind: r.kind, p_can_sell: r.canSell, p_note: r.note,
    p_info: r.info, p_employee_id: r.employeeId, p_reported_at: r.at,
  }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
  if (error) throw new Error(error.message)
  return data as number
}

/** The report's number, or null when it could not be sent now and waits on this device. Throws when it could not be kept either. */
export async function submitReport(r: PosReport): Promise<number | null> {
  let kept = true
  try { localStorage.setItem(PREFIX + r.id, JSON.stringify(r)) } catch { kept = false }
  try {
    const number = await send(r)
    if (kept) localStorage.removeItem(PREFIX + r.id)
    return number
  } catch (e) {
    if (!kept) throw e
    console.warn('[POS] report not sent, kept on this device:', e)
    return null
  }
}

/** Sends the reports waiting on this device. Sending one twice is harmless: the database saves it once per id. */
export async function sendWaitingReports(): Promise<void> {
  const keys = Object.keys(localStorage).filter(k => k.startsWith(PREFIX))
  for (const key of keys) {
    const text = localStorage.getItem(key)
    if (!text) continue
    try {
      await send(JSON.parse(text) as PosReport)
      localStorage.removeItem(key)
    } catch (e) {
      console.warn('[POS] waiting report not sent, trying again later:', e)
    }
  }
}
