import { NextResponse } from 'next/server'
import { verifyAdminSession } from '@/lib/admin-session'
import { followMapLink } from '@/lib/map-link'

// Lives under /api/admin/db because the login cookie is only sent to /admin and /api/admin/db.
export const runtime = 'edge'

const TIMEOUT_MS = 5000

export async function POST(request: Request) {
  if (!(await verifyAdminSession(request.headers.get('cookie')))) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }
  let url: unknown
  try {
    url = (await request.json())?.url
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }
  if (typeof url !== 'string' || url.length > 2000) {
    return NextResponse.json({ error: 'url (string) required.' }, { status: 400 })
  }
  try {
    const data = await followMapLink(url, (u, o) => fetch(u, o), AbortSignal.timeout(TIMEOUT_MS))
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('map-link:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'The link could not be opened.', code: 'link_unreachable' }, { status: 504 })
  }
}
