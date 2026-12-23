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

export const inquiryNumber = (id: string) => id.slice(0, 8).toUpperCase()

const ANSWERS: readonly unknown[] = ['saved', 'invalid', 'too_many', 'failed'] satisfies InquiryAnswer[]

// 'saved' only when the server says so; no answer or a strange one is 'failed'.
export async function sendInquiry(inquiry: Inquiry): Promise<InquiryAnswer> {
  try {
    const res = await fetch('/api/inquiry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inquiry), signal: AbortSignal.timeout(20_000),
    })
    const { result } = await res.json() as { result?: InquiryAnswer }
    return ANSWERS.includes(result) ? result as InquiryAnswer : 'failed'
  } catch (e) {
    console.error('inquiry not sent', e)
    return 'failed'
  }
}
