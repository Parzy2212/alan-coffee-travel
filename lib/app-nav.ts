// The one menu for the shop app (/cafe, /shop/*, POS ☰). Approved map 2026-11-11.
// Hidden until fixed (not listed): customers & loyalty, finance, Alan AI, audit log,
// Telegram/LINE, billing. All /shop/settings/* pages point to /cafe?tab=settings (one settings page, 2026-11-11).

export type AppNavItem = {
  href: string
  label: string
  icon: string
  soloHidden?: boolean
}

export type AppNavGroup = { label: string; module?: boolean; items: AppNavItem[] }

export const APP_NAV: AppNavGroup[] = [
  { label: 'ขาย', items: [
    { href: '/pos', label: 'หน้าขาย', icon: '🛒' },
  ]},
  { label: 'ภาพรวม', items: [
    { href: '/cafe?tab=dashboard', label: 'ภาพรวมวันนี้', icon: '📊' },
    { href: '/owner',              label: 'ภาพรวม (มือถือ)', icon: '📱' },
    // /admin asks for its own password; without this line nothing in the shop app leads to the till's reports
    { href: '/admin',              label: 'ปัญหาจากหน้าขาย · ข้อความลูกค้า', icon: '📨' },
  ]},
  { label: 'เมนู', items: [
    { href: '/cafe?tab=menu',       label: 'เมนูและราคา', icon: '🍽️' },
    { href: '/cafe?tab=categories', label: 'หมวดหมู่', icon: '🗂️' },
  ]},
  { label: 'สต็อก', items: [
    { href: '/cafe?tab=stock',    label: 'วัตถุดิบ',             icon: '📦' },
  ]},
  { label: 'ทีมงาน', items: [
    { href: '/shop/team',           label: 'บัญชีและสิทธิ์', icon: '👥', soloHidden: true },
    { href: '/shop/team/employees', label: 'พนักงานและ PIN',  icon: '🏷️' },
  ]},
  { label: 'ตั้งค่า', items: [
    { href: '/cafe?tab=settings', label: 'ตั้งค่าร้าน',  icon: '⚙️' },
    { href: '/account/profile',   label: 'บัญชีของฉัน', icon: '👤' },
  ]},
  { label: 'โมดูลเสริม', module: true, items: [
    { href: '/queue',                label: 'จอคิว TV',          icon: '📺' },
    { href: '/cafe?tab=staff',       label: 'พนักงาน & ลงเวลา', icon: '⏱️', soloHidden: true },
    { href: '/cafe?tab=schedule',    label: 'ตารางงาน',         icon: '📅', soloHidden: true },
    { href: '/staff',                label: 'จอลงเวลา', icon: '🪪', soloHidden: true },
    { href: '/cafe?tab=recipe-cost', label: 'ต้นทุนเมนู',       icon: '🧮' },
    { href: '/cafe/templates',       label: 'เมนูสำเร็จรูป (ร้านใหม่)',      icon: '⚡' },
    { href: '/cafe/health-check',    label: 'ตรวจความพร้อมก่อนเปิดร้าน',    icon: '✅' },
  ]},
]

export function cafeTabOf(href: string): string | null {
  const m = href.match(/^\/cafe\?tab=([a-z-]+)$/)
  return m ? m[1] : null
}

export const CAFE_TABS: string[] = APP_NAV.flatMap(g => g.items).map(i => cafeTabOf(i.href)).filter((t): t is string => !!t)

export function cafeTabLabel(tab: string): string | undefined {
  return APP_NAV.flatMap(g => g.items).find(i => cafeTabOf(i.href) === tab)?.label
}
