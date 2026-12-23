import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { clientScope } from '@/lib/client-scope'
import type { Inquiry, InquiryAnswer } from '@/lib/inquiry'

// The only place a visitor's request is written. submit_inquiry (migration 091) checks the fields, limits how
// many one sender can save and tells the owner. Only this server may call it.
export const runtime = 'edge'

const MAX_BODY = 20_000
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const answer = (result: InquiryAnswer, status: number) => NextResponse.json({ result }, { status, headers: { 'Cache-Control': 'no-store' } })

// Date.parse accepts 30 February and moves it into March
function isDate(date: string): boolean {
  if (!/^[12]\d{3}-\d{2}-\d{2}$/.test(date)) return false
  const at = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(date)
}

export async function POST(request: Request) {
  // a page of another site cannot send this type without asking first, and is refused then
  if (!request.headers.get('content-type')?.startsWith('application/json')) return answer('invalid', 415)
  let body: Partial<Record<keyof Inquiry, unknown>>
  try {
    const text = await request.text()
    if (text.length > MAX_BODY) return answer('invalid', 413)
    body = JSON.parse(text)
  } catch {
    return answer('invalid', 400)
  }
  if (!body || typeof body !== 'object') return answer('invalid', 400)

  const text = (v: unknown) => typeof v === 'string' && v.trim() ? v : null
  const id = (v: unknown) => typeof v === 'string' && UUID.test(v) ? v : null
  const date = text(body.date)
  if (date && !isDate(date)) return answer('invalid', 400)
  if (body.group != null && !(Number.isInteger(body.group) && Number(body.group) >= 1 && Number(body.group) <= 100)) return answer('invalid', 400)
  if (Object.values(body).some(v => typeof v === 'string' && v.includes('\0'))) return answer('invalid', 400) // Postgres cannot store it

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('inquiry: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set')
    return answer('failed', 503)
  }
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data, error } = await supabase.rpc('submit_inquiry', {
    p_id: id(body.id), p_scope: clientScope(request), p_kind: text(body.kind), p_name: text(body.name), p_phone: text(body.phone),
    p_email: text(body.email), p_message: text(body.message), p_country: text(body.country), p_date: date, p_group: body.group ?? null,
    p_guide_id: id(body.guideId), p_experience_id: id(body.experienceId),
  })
  if (error) {
    console.error('submit_inquiry failed:', error.code, error.message)
    return answer('failed', 503)
  }
  if (data === 'saved') return answer('saved', 200)
  if (data === 'too_many') return answer('too_many', 429)
  if (data === 'invalid') return answer('invalid', 400)
  console.error('submit_inquiry: unknown answer', data)
  return answer('failed', 503)
}
