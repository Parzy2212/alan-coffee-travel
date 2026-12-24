import { OfflineIndicator } from '@/components/OfflineIndicator'

export { metadata } from '@/components/PrivateSection'

// a section staff work in: it says when the internet is gone. Visitors' pages take no orders and do not say it
export default function ShopSection({ children }: { children: React.ReactNode }) {
  return <>{children}<OfflineIndicator /></>
}
