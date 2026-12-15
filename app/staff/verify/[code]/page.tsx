import type { Metadata } from 'next'
import VerifyClient from './VerifyClient'

// next-on-pages only builds per-request pages on the edge runtime
export const runtime = 'edge'
// the address holds a one-time code
export const metadata: Metadata = { title: 'ยืนยันลงเวลา — Alan Cafe OS', robots: { index: false, follow: false }, referrer: 'no-referrer' }

// opened on the staff member's own phone, which is not signed in: the one-time code is the only key
export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  return <VerifyClient code={(await params).code} />
}
