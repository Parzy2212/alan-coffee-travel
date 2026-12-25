import ShopSection from '@/components/ShopSection'
import { CafeScope } from './CafeScope'

export { metadata } from '@/components/ShopSection'

export default function CafeLayout({ children }: { children: React.ReactNode }) {
  return <ShopSection><CafeScope>{children}</CafeScope></ShopSection>
}
