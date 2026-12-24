import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { MapLink } from '@/lib/map-link'
import { BAD_PICTURE_TH, BadPicture, cleanPicture } from '@/lib/clean-picture'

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
  | { table: 'guide_destinations'; action: 'set_guide_places'; id: string; data: { destination_ids: string[] } }

export const adminDb = <T = unknown>(payload: AdminDbPayload) => post<T>('/api/admin/db', payload)

// Saves a new row under an id made on this device: when the answer to the first try got lost, trying again
// updates that same row instead of adding a second one.
export async function insertOnce(table: string, id: string, data: Record<string, unknown>): Promise<void> {
  try {
    await adminDb({ table, action: 'insert', data: { id, ...data } })
  } catch (e) {
    if (!(e instanceof AdminError && e.code === '23505' && e.message.includes('_pkey'))) throw e
    await adminDb({ table, action: 'update', id, data })
  }
}

// Only the columns that were changed on this page: the row may have been changed on another device since it was loaded.
// Columns in one group belong together (both halves of a map point) and are sent together. `tried` remembers what an
// earlier attempt sent: its answer may have got lost, so those columns are sent again even when changed back.
export function changedColumns<T extends object>(before: T, after: T, groups: (keyof T)[][], tried: Set<keyof T>): Partial<T> {
  const keys = Object.keys(after) as (keyof T)[]
  for (const k of keys) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) tried.add(k)
  for (const g of groups) if (g.some(k => tried.has(k))) g.forEach(k => tried.add(k))
  const change: Partial<T> = {}
  for (const k of keys) if (tried.has(k)) change[k] = after[k]
  return change
}

export const openMapLink = (url: string) => post<MapLink | { kind: 'dead' }>('/api/admin/db/map-link', { url })

// The server signs an upload link for one file (the public key may not upload); returns the public address.
// `name` has plain characters only and no ending: the server refuses others, so the file's own name is not used.
export async function uploadPicture(bucket: string, name: string, file: File): Promise<string> {
  const { blob, ext } = await cleanPicture(file)
  const path = `${name}.${ext}`
  const { token } = await post<{ token: string }>('/api/admin/db', { action: 'sign_upload', data: { bucket, path } })
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, blob, { contentType: blob.type })
  if (error) throw new AdminError(navigator.onLine ? 'server' : 'offline', error.message)
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

export function errorText(e: unknown): string {
  if (e instanceof BadPicture) return BAD_PICTURE_TH
  if (!(e instanceof AdminError)) return `ระบบแจ้งว่า: ${e instanceof Error ? e.message : String(e)}`
  if (e.kind === 'offline') return 'ต่ออินเทอร์เน็ตไม่ได้ เช็กสัญญาณแล้วลองอีกครั้ง'
  if (e.kind === 'login') return 'หมดเวลาเข้าสู่ระบบแล้ว กดเข้าสู่ระบบใหม่ (เปิดเป็นอีกหน้า) แล้วกลับมาลองอีกครั้ง'
  if (e.code === '23505' && e.message.includes('slug')) return 'ที่อยู่หน้าเว็บนี้มีสถานที่อื่นใช้แล้ว แก้ได้ใน “รายละเอียดเพิ่มเติม”'
  if (e.code === '23503') return e.message.includes('inquiries')
    ? 'มีข้อความลูกค้าที่ถามถึงรายการนี้อยู่ จึงลบไม่ได้ ให้เก็บเป็นฉบับร่างแทน'
    : 'มีรายการที่เลือกไว้ถูกลบไปแล้ว โหลดหน้านี้ใหม่แล้วลองอีกครั้ง'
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
  drop: (id: string) => void
}

export function useAdminList<T extends { id: string }>(table: string): AdminList<T> {
  const [rows, setRows] = useState<T[]>([])
  const [state, setState] = useState<AdminList<T>['state']>('loading')
  const [error, setError] = useState<unknown>(null)
  // `latest`: only the newest answer counts. `busy`: a change made while an answer is on its way makes that answer old.
  const latest = useRef(0)
  const busy = useRef(false)
  const reload = useCallback(async () => {
    const mine = ++latest.current
    busy.current = true
    setState('loading')
    try {
      const found = await post<T[]>('/api/admin/db', { table, action: 'list' })
      if (mine !== latest.current) return
      busy.current = false
      setRows(found)
      setState('ready')
    } catch (e) {
      if (mine !== latest.current) return
      busy.current = false
      setError(e)
      setState('failed')
    }
  }, [table])
  useEffect(() => { void reload() }, [reload])
  const change = useCallback((edit: (rows: T[]) => T[]) => {
    setRows(edit)
    if (busy.current) void reload()
  }, [reload])
  const patch = useCallback((id: string, data: Partial<T>) => change(rows => rows.map(r => r.id === id ? { ...r, ...data } : r)), [change])
  const drop = useCallback((id: string) => change(rows => rows.filter(r => r.id !== id)), [change])
  return { rows, state, error, reload, patch, drop }
}
