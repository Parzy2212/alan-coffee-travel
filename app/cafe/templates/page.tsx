import { BackOffice } from '@/components/BackOffice'
import { TemplatesClient } from './TemplatesClient'

export const metadata = { title: 'เมนูสำเร็จรูป (ร้านใหม่) — Alan Cafe OS' }

export default function TemplatesPage() {
  return <BackOffice><TemplatesClient /></BackOffice>
}
