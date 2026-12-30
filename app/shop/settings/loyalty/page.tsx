import { LoyaltySection } from '@/components/shop/LoyaltySection'

export const metadata = { title: 'ส่วนลด VIP — Alan Cafe OS' }

export default function LoyaltySettingsPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 640 }}>
      <LoyaltySection />
    </div>
  )
}
