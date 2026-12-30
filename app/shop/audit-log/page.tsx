import { MovedNotice } from '@/components/shop/MovedNotice'

export const metadata = { title: 'ประวัติการแก้ไข — Alan Cafe OS' }

// The old audit-log screen is hidden until it works (2026-11-11); its code is in git history.
export default function AuditLogPage() {
  return (
    <MovedNotice
      title="ยังไม่เปิดใช้งาน"
      reason="หน้าประวัติการแก้ไขยังไม่พร้อมใช้ ปิดไว้ก่อน ประวัติการเข้าใช้ของบัญชีคุณดูได้ที่ ตั้งค่า → บัญชีของฉัน → กิจกรรม"
      links={[{ href: '/account/activity', label: 'กิจกรรมของบัญชี' }]}
    />
  )
}
