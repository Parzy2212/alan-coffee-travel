// the hello line of the shop's own screens; without a name there is nobody to name
export function greeting(fullName: string | undefined, now = new Date()): string {
  const h = now.getHours()
  const hello = h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น'
  const first = fullName?.trim().split(' ')[0]
  return first ? `${hello} ${first}` : hello
}
