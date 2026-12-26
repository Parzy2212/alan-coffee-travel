import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { verifyAdminSession } from '@/lib/admin-session'
import { AREAS } from '@/lib/site-stats'

// Visit statistics for /admin. Under /api/admin/db because the admin cookie is only sent there and to /admin.
export const runtime = 'edge'

const PERIODS = [1, 7, 30, 90]
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  if (!(await verifyAdminSession(request.headers.get('cookie')))) return reply({ error: 'Unauthorized.' }, 401)
  let body: { action?: unknown; days?: unknown; area?: unknown; key?: unknown; value?: unknown }
  try {
    body = await request.json()
  } catch {
    return reply({ error: 'Invalid JSON body.' }, 400)
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return reply({ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.' }, 500)
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  // null = every area together
  const area = body.area === null || (AREAS as readonly unknown[]).includes(body.area) ? body.area as string | null : undefined
  if (area === undefined) return reply({ error: 'Unknown area.' }, 400)

  if (body.action === 'report') {
    if (!PERIODS.includes(body.days as number)) return reply({ error: 'Unknown period.' }, 400)
    const { data, error } = await supabase.rpc('site_stats_report', { p_area: area, p_days: body.days })
    if (error) return reply({ error: error.message, code: error.code }, 500)
    return reply({ data })
  }
  if (body.action === 'target') {
    if (area === null || typeof body.key !== 'string' || !Number.isInteger(body.value)) return reply({ error: 'This change is not allowed.' }, 400)
    const { data, error } = await supabase.rpc('site_stats_set_target', { p_area: area, p_key: body.key, p_value: body.value })
    if (error) return reply({ error: error.message, code: error.code }, 500)
    if (data !== true) return reply({ error: 'This change is not allowed.' }, 400)
    return reply({ data: true })
  }
  return reply({ error: 'Unknown action.' }, 400)
}
