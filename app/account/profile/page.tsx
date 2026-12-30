import { BackOffice } from '@/components/BackOffice'
import { ProfileSection } from '@/components/account/ProfileSection'

export const metadata = { title: 'บัญชีของฉัน — Alan Cafe OS' }

export default function ProfilePage() {
  return (
    <BackOffice narrow>
      <ProfileSection />
    </BackOffice>
  )
}
