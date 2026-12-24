import { AuthGuard } from '@/components/AuthGuard'
import { TemplatesClient } from './TemplatesClient'

export const metadata = { title: 'ตั้งร้านด่วน — Alan Cafe OS' }

export default function TemplatesPage() {
  return <AuthGuard><TemplatesClient /></AuthGuard>
}
