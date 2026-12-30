import { BackOffice } from '@/components/BackOffice'

export { metadata } from '@/components/PosSection'

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <BackOffice narrow>{children}</BackOffice>
}
