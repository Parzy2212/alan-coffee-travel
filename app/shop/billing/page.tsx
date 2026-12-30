import { MovedNotice } from '@/components/shop/MovedNotice'

export const metadata = { title: 'ค่าบริการ — Alan Cafe OS' }

export default function BillingPage() {
  return (
    <MovedNotice
      title="ยังไม่เปิดใช้งาน"
      reason="หน้าค่าบริการยังไม่พร้อมใช้ ปิดไว้ก่อน"
      links={[{ href: '/cafe?tab=dashboard', label: 'กลับหน้าภาพรวม' }]}
    />
  )
}
