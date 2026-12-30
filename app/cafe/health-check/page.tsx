import { BackOffice } from '@/components/BackOffice'
import { HealthCheckClient } from './HealthCheckClient'

export const metadata = { title: 'ตรวจความพร้อม — Alan Cafe OS' }

export default function HealthCheckPage() {
  return <BackOffice><HealthCheckClient /></BackOffice>
}
