import { BackOffice } from '@/components/BackOffice'
import { ImportClient } from './ImportClient'

export const metadata = { title: 'นำเข้าหลายรายการ — Alan Cafe OS' }

export default function ImportPage() {
  return <BackOffice><ImportClient /></BackOffice>
}
