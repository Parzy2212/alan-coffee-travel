import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminError } from '@/components/admin/api'
import type { Area } from '@/lib/site-stats'
import type { Report, TargetKey } from './types'

async function call<T>(body: object): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/admin/db/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch (e) {
    throw new AdminError('offline', e instanceof Error ? e.message : String(e))
  }
  if (res.status === 401) throw new AdminError('login', 'Not signed in')
  const json = await res.json().catch(() => ({})) as { data?: T; error?: string; code?: string }
  if (!res.ok || json.data === undefined) throw new AdminError('server', json.error ?? `HTTP ${res.status}`, json.code)
  return json.data
}

// area null = every area together. `report` is only ever the answer for what is asked now: never old or made-up numbers.
export function useStats(area: Area | null, days: number) {
  const [answer, setAnswer] = useState<{ for: string; report?: Report; error?: unknown } | null>(null)
  const [targetError, setTargetError] = useState<unknown>(null)
  const latest = useRef(0)
  const wanted = `${area} ${days}`
  const reload = useCallback(async () => {
    const mine = ++latest.current
    setAnswer(null)
    try {
      const report = await call<Report>({ action: 'report', area, days })
      if (mine === latest.current) setAnswer({ for: `${area} ${days}`, report })
    } catch (error) {
      if (mine === latest.current) setAnswer({ for: `${area} ${days}`, error })
    }
  }, [area, days])
  useEffect(() => { void reload() }, [reload])
  const setTarget = async (key: TargetKey, value: number) => {
    setTargetError(null)
    try {
      await call({ action: 'target', area, key, value })
      await reload()
      return true
    } catch (e) {
      setTargetError(e)
      return false
    }
  }
  const now = answer?.for === wanted ? answer : null
  return { loading: !now, report: now?.report, error: now?.error, targetError, reload, setTarget }
}
