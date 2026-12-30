import { BackOffice } from '@/components/BackOffice'
import { OwnerClient } from './OwnerClient'

export const metadata = { title: 'ภาพรวม (มือถือ) — Alan Cafe OS' }

export default function OwnerPage() {
  return (
    <BackOffice>
      <OwnerClient />
    </BackOffice>
  )
}
