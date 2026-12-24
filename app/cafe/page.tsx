import { AuthGuard } from '@/components/AuthGuard'
import CafeClient from './CafeClient'

export const metadata = { title: 'หลังบ้าน — Alan Cafe OS' }

export default function CafePage() {
  return (
    <AuthGuard>
      <CafeClient />
    </AuthGuard>
  )
}
