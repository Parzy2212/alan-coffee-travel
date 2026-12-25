import type { Metadata } from 'next'
import { AuthGuard } from '@/components/AuthGuard'
import { PosOfflineBanner } from '@/components/pos/PosOfflineBanner'
import { OneTab } from '@/components/pos/OneTab'
import POSClient from './POSClient'

export const metadata: Metadata = {
  title: 'POS | Alan Cafe OS',
  robots: { index: false, follow: false },
}

export default function POSPage() {
  return (
    <>
      <AuthGuard>
        <OneTab>
          <POSClient />
        </OneTab>
      </AuthGuard>
      <PosOfflineBanner />
    </>
  )
}
