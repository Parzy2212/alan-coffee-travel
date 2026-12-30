import { BackOffice } from '@/components/BackOffice'
import { PasswordSection } from '@/components/account/PasswordSection'
import { SessionsSection } from '@/components/account/SessionsSection'
import { ActivitySection } from '@/components/account/ActivitySection'

export const metadata = { title: 'ความปลอดภัย — Alan Cafe OS' }

export default function SecurityPage() {
  return (
    <BackOffice narrow>
      <p style={{ color: 'var(--site-sec)', fontSize: 14, marginBottom: 16 }}>จัดการรหัสผ่าน เซสชัน และความปลอดภัยของบัญชี</p>

      <PasswordSection />
      <SessionsSection />
      <ActivitySection />
    </BackOffice>
  )
}
