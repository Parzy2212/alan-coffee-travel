import type { Metadata } from 'next'
import { ShopsClosed } from '@/components/ShopsClosed'

export const metadata: Metadata = {
  title: 'Alan CafeOS ยังไม่เปิดรับร้านใหม่',
  description: 'ตอนนี้ใช้เฉพาะร้าน Alan Coffee & Travel',
}

export default function PricingPage() {
  return <ShopsClosed />
}
