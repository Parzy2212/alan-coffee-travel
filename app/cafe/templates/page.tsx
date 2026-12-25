import { AuthGuard } from '@/components/AuthGuard'
import { TemplatesClient } from './TemplatesClient'

export const metadata = { title: 'เมนูสำเร็จรูป (ร้านใหม่) — Alan Cafe OS' }

export default function TemplatesPage() {
  return <AuthGuard><TemplatesClient /></AuthGuard>
}
