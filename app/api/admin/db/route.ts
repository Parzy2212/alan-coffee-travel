import { airbnbUrl } from '@/lib/airbnb'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isAdminAuthConfigured, readAdminCookies, verifyAdminSession } from '@/lib/admin-session'

export const runtime = 'edge'

// ─── Allowed tables and actions (whitelist — never trust client input) ─────────

const ALLOWED_TABLES = [
  'destinations',
  'guides',
  'guide_destinations',
  'site_settings',
] as const
type AllowedTable = (typeof ALLOWED_TABLES)[number]

const ALLOWED_ACTIONS = [
  'insert',
  'update',
  'delete',
  'set_guide_places',
  'upsert',
] as const
type AllowedAction = (typeof ALLOWED_ACTIONS)[number]

// What /admin shows, drafts and customer messages included. Read here, after the login check, because the
// public key sees only published rows and no messages at all; that must stay so.
const LISTS = {
  destinations: { select: '*', limit: 1000 },
  guides: { select: '*, guide_destinations(destination_id)', limit: 1000 },
  experiences: { select: 'id, slug, title_en, category, region, price_per_person_lak, status, featured, rating_avg, review_count, guide_id', limit: 1000 },
  inquiries: { select: 'id, name, phone, email, country, preferred_date, group_size, message, contact_via, status, created_at, guide_id, experience_id, destination_id', limit: 1000 },
  pos_reports: { select: 'id, number, kind, can_sell, note, info, reported_at, created_at, status, answer, employees(name)', limit: 200 },
} as const

// Tables where /admin may only change these fields, to these values, one row at a time.
const LIMITED_UPDATES: Record<string, Record<string, (v: unknown) => boolean>> = {
  experiences: {
    status: v => v === 'active' || v === 'draft' || v === 'inactive',
    featured: v => typeof v === 'boolean',
  },
  inquiries: { status: v => v === 'contacted' || v === 'closed' },
  pos_reports: { status: v => v === 'new' || v === 'done' },
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Picture folders /admin may upload to. The browser gets a one-file upload link: the public key has no
// upload right of its own.
// Plain characters only, no ".." folder: anything else (%2e%2e, a backslash) could lead the server's own key elsewhere.
const UPLOAD_PATH = /^(?!\.{1,2}(\/|$))[A-Za-z0-9._-]+(\/(?!\.{1,2}(\/|$))[A-Za-z0-9._-]+)*$/
const UPLOAD_BUCKETS = ['site-assets', 'destination-images', 'guide-photos'] as const

// ─── Service-role Supabase client (server-side only, bypasses RLS) ───────────

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured on the server.')
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(request: Request) {
  try {
    // 1. Verify admin session cookie (middleware does not cover /api)
    if (!isAdminAuthConfigured()) {
      return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 })
    }
    const cookieHeader = request.headers.get('cookie')
    if (readAdminCookies(cookieHeader).length === 0) {
      return NextResponse.json({ error: 'Unauthorized — no session.' }, { status: 401 })
    }
    if (!(await verifyAdminSession(cookieHeader))) {
      return NextResponse.json({ error: 'Unauthorized — invalid session.' }, { status: 401 })
    }

    // 2. Parse and validate request body
    let body: {
      table?: unknown
      action?: unknown
      data?: unknown
      id?: unknown
    }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
    }

    const { table, action, data, id } = body

    if (action === 'sign_upload') {
      const d = data as Record<string, unknown> | null | undefined
      const bucket = d?.bucket, path = d?.path
      if (typeof bucket !== 'string' || !(UPLOAD_BUCKETS as readonly string[]).includes(bucket)
        || typeof path !== 'string' || path.length > 300 || !UPLOAD_PATH.test(path)) {
        return NextResponse.json({ error: 'This upload is not allowed.' }, { status: 400 })
      }
      const { data: signed, error } = await getServiceClient().storage.from(bucket).createSignedUploadUrl(path, { upsert: true })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ ok: true, data: { token: signed.token } })
    }

    if (action === 'list') {
      if (typeof table !== 'string' || !Object.hasOwn(LISTS, table)) {
        return NextResponse.json({ error: 'This list is not allowed.' }, { status: 400 })
      }
      const list = LISTS[table as keyof typeof LISTS]
      const { data: found, error } = await getServiceClient().from(table).select(list.select)
        .order('created_at', { ascending: false }).limit(list.limit)
      if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
      return NextResponse.json({ ok: true, data: found }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const limited = typeof table === 'string' && Object.hasOwn(LIMITED_UPDATES, table) ? LIMITED_UPDATES[table] : null
    if (limited) {
      const fields = data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data) : []
      if (action !== 'update' || !fields.length || !fields.every(([k, v]) => Object.hasOwn(limited, k) && limited[k](v))) {
        return NextResponse.json({ error: 'This change is not allowed.' }, { status: 403 })
      }
    }

    if (typeof table !== 'string' || !(limited || (ALLOWED_TABLES as readonly string[]).includes(table))) {
      return NextResponse.json({ error: `Table '${table}' is not allowed.` }, { status: 400 })
    }
    if (typeof action !== 'string' || !(ALLOWED_ACTIONS as readonly string[]).includes(action)) {
      return NextResponse.json({ error: `Action '${action}' is not allowed.` }, { status: 400 })
    }

    const safeTable = table as AllowedTable | 'experiences' | 'inquiries' | 'pos_reports'
    const safeAction = action as AllowedAction

    // The shared admin password must not reach the shop's payment details or any other shop
    // setting: those are owner-only through update_payment_setting / update_site_setting (051/052).
    if (safeTable === 'site_settings') {
      const d = data as Record<string, unknown> | null
      const allowed = safeAction === 'upsert' && !!d && typeof d === 'object' && !Array.isArray(d)
        && Object.keys(d).every(k => k === 'key' || k === 'value')
        && typeof d.value === 'string' && (d.key === 'hero_image_url' || (d.key === 'airbnb_url' && (d.value === '' || airbnbUrl(d.value) === d.value)))
      if (!allowed) {
        return NextResponse.json({ error: 'Only the homepage picture and a link to Airbnb can be changed here.' }, { status: 403 })
      }
    }

    // 3. Execute with service-role client (bypasses RLS)
    const supabase = getServiceClient()
    let result: unknown = { ok: true }

    switch (safeAction) {
      case 'insert': {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return NextResponse.json({ error: 'data (object) required for insert.' }, { status: 400 })
        }
        const { data: inserted, error } = await supabase
          .from(safeTable)
          .insert([data])
          .select()
          .single()
        if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        result = inserted
        break
      }

      case 'update': {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return NextResponse.json({ error: 'data (object) required for update.' }, { status: 400 })
        }
        if (typeof id !== 'string' || !id) {
          return NextResponse.json({ error: 'id (string) required for update.' }, { status: 400 })
        }
        const { data: changed, error } = await supabase.from(safeTable).update(data).eq('id', id).select('id')
        if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        if (!changed.length) return NextResponse.json({ error: 'This item no longer exists.', code: 'gone' }, { status: 404 })
        break
      }

      case 'delete': {
        if (typeof id !== 'string' || !id) {
          return NextResponse.json({ error: 'id (string) required for delete.' }, { status: 400 })
        }
        const { error } = await supabase.from(safeTable).delete().eq('id', id)
        if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        break
      }

      // The whole set of places one guide goes to. Adds before it removes, so stopping halfway never leaves the
      // guide with fewer places than before or after, and sending the same set again is harmless.
      case 'set_guide_places': {
        const wanted = (data as { destination_ids?: unknown } | null | undefined)?.destination_ids
        if (safeTable !== 'guide_destinations' || typeof id !== 'string' || !UUID.test(id)
          || !Array.isArray(wanted) || wanted.length > 200 || !wanted.every(w => typeof w === 'string' && UUID.test(w))) {
          return NextResponse.json({ error: 'guide id and destination_ids (up to 200) required.' }, { status: 400 })
        }
        // the page may still list a place that was deleted meanwhile
        const { data: places, error: findError } = await supabase.from('destinations').select('id').in('id', wanted)
        if (findError) return NextResponse.json({ error: findError.message, code: findError.code }, { status: 500 })
        const ids: string[] = places.map(p => p.id)
        if (ids.length) {
          const { error } = await supabase.from('guide_destinations')
            .upsert(ids.map(destination_id => ({ guide_id: id, destination_id })), { onConflict: 'guide_id,destination_id', ignoreDuplicates: true })
          if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        }
        const others = supabase.from('guide_destinations').delete().eq('guide_id', id)
        const { error } = await (ids.length ? others.not('destination_id', 'in', `(${ids.join(',')})`) : others)
        if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        result = ids
        break
      }

      case 'upsert': {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return NextResponse.json({ error: 'data (object) required for upsert.' }, { status: 400 })
        }
        const { error } = await supabase.from(safeTable).upsert(data)
        if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
        break
      }
    }

    const { error: auditErr } = await supabase.from('audit_logs').insert({
      action:     safeAction,
      table_name: safeTable,
      row_id:     typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null,
      after_data: (data ?? {}) as Record<string, unknown>,
      staff_name: 'admin (shared password)',
      ip_address: request.headers.get('cf-connecting-ip'),
    })
    // The change itself is already saved, so the response stays ok; a missing log line goes to the server log
    if (auditErr) console.error('admin audit log not written:', auditErr.message)

    return NextResponse.json({ ok: true, data: result })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error.'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
