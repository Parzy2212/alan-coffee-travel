import type { PaymentBank } from '@/components/pos/terminal/types'

// Where the shop receives transfers, as last loaded on this device: without internet the customer can still scan the QR
export type PaySetup = { banks: PaymentBank[]; qrNumber: string; qrName: string }

const KEY = 'pos_pay_setup'

export function readPaySetup(): PaySetup | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as PaySetup | null } catch { return null /* storage blocked: loaded from the server */ }
}

/** Takes the answer of get_site_settings, keeps it on this device and returns it. */
export function savePaySetup(settings: Record<string, unknown> | null): PaySetup {
  const setup: PaySetup = {
    banks: banksOf(settings?.payment_banks),
    qrNumber: ((settings?.qr_payment_number as string) ?? '').trim(),
    qrName: (settings?.qr_payment_name as string) ?? '',
  }
  try { localStorage.setItem(KEY, JSON.stringify(setup)) } catch { /* storage blocked: loaded again next time */ }
  return setup
}

function banksOf(saved: unknown): PaymentBank[] {
  try {
    const banks: unknown = JSON.parse((saved as string) || '[]')
    return Array.isArray(banks) ? banks as PaymentBank[] : []
  } catch { return [] /* unreadable: the same as no account, the payment window then says so */ }
}
