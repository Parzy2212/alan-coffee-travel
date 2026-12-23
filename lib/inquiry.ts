export type Inquiry = {
  id: string // made by the form; sending the same id again does not save twice
  kind: 'web' | 'guide_application'
  name: string
  phone: string
  email: string
  message: string
  country?: string
  date?: string
  group?: number | null
  guideId?: string | null
  experienceId?: string | null
}
export type InquiryAnswer = 'saved' | 'invalid' | 'too_many' | 'failed'

// crypto.randomUUID and AbortSignal.timeout are missing on older iPhones (iOS 15)
export function newInquiryId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

export const inquiryNumber = (id: string) => id.slice(0, 8).toUpperCase()

const ANSWERS: readonly unknown[] = ['saved', 'invalid', 'too_many', 'failed'] satisfies InquiryAnswer[]

// 'saved' only when the server says so; no answer or a strange one is 'failed'.
export async function sendInquiry(inquiry: Inquiry): Promise<InquiryAnswer> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20_000)
  try {
    const res = await fetch('/api/inquiry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inquiry), signal: stop.signal,
    })
    const { result } = await res.json() as { result?: InquiryAnswer }
    return ANSWERS.includes(result) ? result as InquiryAnswer : 'failed'
  } catch (e) {
    console.error('inquiry not sent', e)
    return 'failed'
  } finally {
    clearTimeout(timer)
  }
}
