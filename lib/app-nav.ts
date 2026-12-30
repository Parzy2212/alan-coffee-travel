// The five places of the back office. The frame (components/BackOffice.tsx) and the ☰ of the till both read this list.
// Pages without a line here (customers, finance, AI, audit log) are hidden until they work.

type NavLink = { href: string; label: string; soloHidden?: boolean }
export type Place = {
  label: string
  icon: 'chart' | 'cup' | 'box' | 'user' | 'sliders'
  /** shown as a strip under the title */
  parts: NavLink[]
  /** pages that are opened less often. One with parts of its own has them in the strip instead of the place's */
  rows: (NavLink & { parts?: NavLink[] })[]
}

const SETTINGS: Place = {
  label: 'ตั้งค่า', icon: 'sliders',
  parts: [{ href: '/cafe?tab=settings', label: 'ตั้งค่า' }],
  rows: [
    { href: '/account/profile', label: 'บัญชีของฉัน', parts: [
      { href: '/account/profile',  label: 'โปรไฟล์' },
      { href: '/account/security', label: 'ความปลอดภัย' },
      { href: '/account/activity', label: 'กิจกรรม' },
    ] },
    { href: '/queue',             label: 'จอคิว' },
    { href: '/cafe/health-check', label: 'ตรวจความพร้อม' },
    // /admin asks for its own password; without this line nothing in the shop app leads to the till's reports
    { href: '/admin',             label: 'ปัญหาและข้อความลูกค้า' },
  ],
}

export const PLACES: Place[] = [
  { label: 'ภาพรวม', icon: 'chart', parts: [
    { href: '/cafe',  label: 'ภาพรวมวันนี้' },
    { href: '/owner', label: 'ภาพรวม (มือถือ)' },
  ], rows: [] },
  { label: 'เมนู', icon: 'cup', parts: [
    { href: '/cafe?tab=menu',        label: 'รายการ' },
    { href: '/cafe?tab=categories',  label: 'หมวดหมู่' },
    { href: '/cafe?tab=recipe-cost', label: 'ต้นทุนและกำไร' },
  ], rows: [
    { href: '/cafe/import',    label: 'นำเข้าหลายรายการ' },
    { href: '/cafe/templates', label: 'เมนูสำเร็จรูป (ร้านใหม่)' },
  ] },
  { label: 'สต็อก', icon: 'box', parts: [{ href: '/cafe?tab=stock', label: 'สต็อก' }], rows: [] },
  { label: 'พนักงาน', icon: 'user', parts: [
    { href: '/cafe?tab=staff',      label: 'วันนี้', soloHidden: true },
    { href: '/cafe?tab=schedule',   label: 'ตารางงาน', soloHidden: true },
    { href: '/shop/team/employees', label: 'รายชื่อและ PIN' },
    { href: '/shop/team',           label: 'สิทธิ์', soloHidden: true },
  ], rows: [{ href: '/staff', label: 'จอลงเวลา', soloHidden: true }] },
  SETTINGS,
]

// old addresses that still open but are not in a list
const UNLISTED: Record<string, string> = {
  '/shop/settings/loyalty': 'ส่วนลด VIP',
  '/shop/billing': 'ค่าบริการ',
  '/shop/audit-log': 'ประวัติการแก้ไข',
  '/account/notifications': 'การแจ้งเตือน',
}

export function cafeTabOf(href: string): string | null {
  if (href === '/cafe') return 'dashboard'
  return href.match(/^\/cafe\?tab=([a-z-]+)$/)?.[1] ?? null
}

export const cafeAddress = (tab: string) => tab === 'dashboard' ? '/cafe' : `/cafe?tab=${tab}`

export const CAFE_TABS: string[] = PLACES.flatMap(p => p.parts).map(p => cafeTabOf(p.href)).filter(t => t !== null)

export const shownTo = (solo: boolean) => (link: NavLink) => !solo || !link.soloHidden

/** the address a place opens: its first part this shop uses */
export const placeHref = (place: Place, solo: boolean) => place.parts.filter(shownTo(solo))[0].href

/** which place a page belongs to, its title, and the strip above it. The first page of a list is called what was pressed to get there */
export function locate(address: string, solo: boolean): { place: Place; title: string; parts: NavLink[] } {
  for (const place of PLACES) {
    const parts = place.parts.filter(shownTo(solo))
    const part = place.parts.find(p => p.href === address)
    if (part) return { place, title: part === parts[0] ? place.label : part.label, parts }
    for (const row of place.rows) {
      if (row.href === address) return { place, title: row.label, parts: row.parts ?? parts }
      const inner = row.parts?.find(p => p.href === address)
      if (inner) return { place, title: inner.label, parts: row.parts! }
    }
  }
  return { place: SETTINGS, title: UNLISTED[address] ?? SETTINGS.label, parts: SETTINGS.parts }
}
