import { AuthGuard } from '@/components/AuthGuard'
import { OwnerClient } from './OwnerClient'

export const metadata = { title: 'ภาพรวม (มือถือ) — Alan Cafe OS' }

export default function OwnerPage() {
  return (
    <AuthGuard>
      <OwnerClient />
    </AuthGuard>
  )
}
