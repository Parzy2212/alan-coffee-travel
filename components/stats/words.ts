// Thai names for what the report holds in codes.
import type { Action, ListName, Report, Totals } from './types'

const regions = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['th'], { type: 'region' }) : null
const languages = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['th'], { type: 'language' }) : null
const named = (names: Intl.DisplayNames | null, code: string) => { try { return names?.of(code) ?? code } catch { return code /* a code the browser does not know */ } }

export const number = (n: number) => n.toLocaleString('th-TH')
export const percent = (part: number, all: number) => all ? `${Math.round(part / all * 100)}%` : '–'
export const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export function duration(seconds: number | null): string {
  if (seconds === null) return '–'
  return seconds < 60 ? `${seconds} วินาที` : `${Math.floor(seconds / 60)} นาที ${seconds % 60} วินาที`
}

const PAGES: Record<string, string> = {
  '/': 'หน้าแรก', '/destinations': 'รายการสถานที่', '/history': 'ประวัติศาสตร์', '/food': 'อาหาร', '/map': 'แผนที่', '/about': 'เกี่ยวกับเรา',
  '/contact': 'ติดต่อ', '/experiences': 'ทริป', '/guides': 'รายชื่อไกด์', '/become-a-guide': 'สมัครเป็นไกด์',
}
const UNDER: [string, string][] = [['/destinations/', 'สถานที่'], ['/experiences/', 'ทริป'], ['/guides/', 'ไกด์']]
function decoded(text: string) { try { return decodeURIComponent(text) } catch { return text /* half a code at the end of a cut address */ } }
export function pageName(path: string): string {
  if (PAGES[path]) return PAGES[path]
  const under = UNDER.find(([start]) => path.startsWith(start))
  return under ? `${under[1]}: ${decoded(path.slice(under[0].length))}` : decoded(path)
}

const SOURCES: Record<string, string> = {
  '': 'เข้าตรง หรือไม่บอกที่มา', 'google.com': 'Google', 'www.google.com': 'Google', 'bing.com': 'Bing', 'www.bing.com': 'Bing',
  'l.facebook.com': 'Facebook', 'm.facebook.com': 'Facebook', 'lm.facebook.com': 'Facebook', 'www.facebook.com': 'Facebook',
}
const FIXED: Partial<Record<ListName, Record<string, string>>> = {
  devices: { mobile: 'มือถือ', tablet: 'แท็บเล็ต', desktop: 'คอมพิวเตอร์' },
  widths: { '<480': 'มือถือ (กว้างไม่ถึง 480)', '480-767': '480–767', '768-1023': '768–1023', '1024-1439': '1024–1439', '1440+': 'จอใหญ่ (1440 ขึ้นไป)' },
  networks: { 'slow-2g': 'ช้ามาก', '2g': 'ช้า (2G)', '3g': 'ปานกลาง (3G)', '4g': 'เร็ว (4G ขึ้นไป)' },
}
export function nameIn(list: ListName, name: string): string {
  if (list === 'sources') return SOURCES[name] ?? name
  if (!name) return 'ไม่ทราบ'
  if (list === 'countries') return named(regions, name)
  if (list === 'languages' || list === 'browser_languages') return named(languages, name)
  return FIXED[list]?.[name] ?? name
}

const CLICKS: Record<string, string> = { whatsapp: 'กด WhatsApp', phone: 'กดเบอร์โทร', facebook: 'กด Facebook ของเรา', airbnb: 'กดไป Airbnb (ห้องพัก)', map: 'กดเปิดแผนที่', source: 'กดลิงก์แหล่งข้อมูล/เว็บอื่น', menu: 'กดเมนู' }
export function actionName(a: Pick<Action, 'kind' | 'label' | 'target'>): string {
  if (a.kind === 'form') return a.label === 'sent' ? 'ส่งแบบฟอร์มสอบถาม' : 'เริ่มกรอกแบบฟอร์มสอบถาม'
  if (a.kind === 'photo') return 'เปิดดูรูปสถานที่'
  if (a.kind === 'pin') return `เปิดหมุดบนแผนที่: ${decoded(a.target)}`
  if (a.kind === 'lang') return `เปลี่ยนภาษาเป็น ${named(languages, a.label)}`
  const what = CLICKS[a.label] ?? a.label
  return a.label === 'menu' ? `${what}: ${pageName(a.target.replace(/#.*/, ''))}${a.target.includes('#') ? ` (${a.target.split('#')[1]})` : ''}` : a.target ? `${what}: ${a.target}` : what
}

const PERIOD: Record<number, [string, string]> = { 1: ['วันนี้', 'เมื่อวาน (ทั้งวัน)'], 7: ['7 วันล่าสุด', '7 วันก่อนหน้า'], 30: ['30 วันล่าสุด', '30 วันก่อนหน้า'], 90: ['90 วันล่าสุด', '90 วันก่อนหน้า'] }
export const periodName = (days: number) => PERIOD[days]?.[0] ?? `${days} วัน`
export const beforeName = (days: number) => PERIOD[days]?.[1] ?? 'ช่วงก่อนหน้า'

export function change(report: Report, key: keyof Totals): string {
  if (!report.comparable) return 'ยังเทียบไม่ได้ (เพิ่งเริ่มเก็บ)'
  const diff = report.current[key] - report.previous[key]
  const than = beforeName(report.period_days)
  return diff === 0 ? `เท่ากับ ${than}` : `${diff > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${number(Math.abs(diff))} จาก ${than}`
}

// one plain sentence for the top of the page
export function summary(report: Report): string {
  const t = report.current, when = periodName(report.period_days)
  if (!t.visitors) return `${when}ยังไม่มีคนเข้าเว็บที่นับได้`
  const contact = t.contact_visits ? `มี ${number(t.contact_visits)} ครั้งที่กดติดต่อเรา` : 'ยังไม่มีใครกดติดต่อ'
  return `${when}มีคนเข้าประมาณ ${number(t.visitors)} คน เปิดดู ${number(t.views)} หน้า และ${contact}`
}
