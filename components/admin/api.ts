import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { MapLink } from '@/lib/map-link'

// Everything /admin reads or writes goes through /api/admin/db, which checks the admin login first.

export class AdminError extends Error {
  constructor(readonly kind: 'login' | 'offline' | 'server', message: string, readonly code?: string) { super(message) }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch (e) {
    throw new AdminError('offline', e instanceof Error ? e.message : String(e))
  }
  if (res.status === 401) throw new AdminError('login', 'Not signed in')
  let json: { data?: T; error?: string; code?: string }
  try {
    json = await res.json()
  } catch {
    throw new AdminError('server', `HTTP ${res.status}`)
  }
  if (!res.ok) throw new AdminError('server', json.error ?? `HTTP ${res.status}`, json.code)
  return json.data as T
}

type AdminDbPayload =
  | { table: string; action: 'insert' | 'upsert'; data: Record<string, unknown> }
  | { table: string; action: 'update'; id: string; data: Record<string, unknown> }
  | { table: string; action: 'delete'; id: string }
  | { table: string; action: 'delete_match'; column: string; value: string }
  | { table: string; action: 'insert_many'; rows: Record<string, unknown>[] }

export const adminDb = <T = unknown>(payload: AdminDbPayload) => post<T>('/api/admin/db', payload)

export const openMapLink = (url: string) => post<MapLink | { kind: 'dead' }>('/api/admin/db/map-link', { url })

// The server signs an upload link for one file (the public key may not upload); returns the public address.
export async function uploadPicture(bucket: string, path: string, file: File): Promise<string> {
  const { token } = await post<{ token: string }>('/api/admin/db', { action: 'sign_upload', data: { bucket, path } })
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file)
  if (error) throw new AdminError(navigator.onLine ? 'server' : 'offline', error.message)
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

// The server accepts plain characters only in a file address, so the picture's own name is not used
export function pictureExt(file: File): string {
  return (file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? 'jpg').toLowerCase()
}

export function errorText(e: unknown): string {
  if (!(e instanceof AdminError)) return `ระบบแจ้งว่า: ${e instanceof Error ? e.message : String(e)}`
  if (e.kind === 'offline') return 'ต่ออินเทอร์เน็ตไม่ได้ เช็กสัญญาณแล้วลองอีกครั้ง'
  if (e.kind === 'login') return 'หมดเวลาเข้าสู่ระบบแล้ว กดเข้าสู่ระบบใหม่ (เปิดเป็นอีกหน้า) แล้วกลับมาลองอีกครั้ง'
  if (e.code === '23505') return 'ที่อยู่หน้าเว็บนี้มีสถานที่อื่นใช้แล้ว แก้ได้ใน “รายละเอียดเพิ่มเติม”'
  if (e.code === '23503') return 'มีข้อความลูกค้าที่ถามถึงรายการนี้อยู่ จึงลบไม่ได้ ให้เก็บเป็นฉบับร่างแทน'
  if (e.code === 'link_unreachable') return 'Google ตอบช้าหรือไม่ตอบ ลิงก์ยังอยู่ในช่อง กดลองอีกครั้งได้เลย'
  if (e.code === 'gone') return 'รายการนี้ถูกลบไปแล้ว ให้กลับไปที่รายการแล้วโหลดใหม่'
  return `ระบบแจ้งว่า: ${e.message}`
}

export type AdminList<T> = {
  rows: T[]
  state: 'loading' | 'ready' | 'failed'
  error: unknown
  reload: () => Promise<void>
  patch: (id: string, change: Partial<T>) => void
}

export function useAdminList<T extends { id: string }>(table: string): AdminList<T> {
  const [rows, setRows] = useState<T[]>([])
  const [state, setState] = useState<AdminList<T>['state']>('loading')
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(async () => {
    setState('loading')
    try {
      setRows(await post<T[]>('/api/admin/db', { table, action: 'list' }))
      setState('ready')
    } catch (e) {
      setError(e)
      setState('failed')
    }
  }, [table])
  useEffect(() => { void reload() }, [reload])
  const patch = useCallback((id: string, change: Partial<T>) => {
    setRows(old => old.map(r => r.id === id ? { ...r, ...change } : r))
  }, [])
  return { rows, state, error, reload, patch }
}
