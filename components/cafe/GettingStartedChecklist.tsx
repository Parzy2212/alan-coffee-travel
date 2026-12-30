'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { LoadError } from '@/components/cafe/shared'
import { MAIN, OK, tint } from '@/lib/site-colors'
import { runHealthCheck } from '@/lib/health-check'
const LS_HIDDEN    = 'alan_checklist_hidden'
const LS_COLLAPSED = 'alan_checklist_collapsed'

type Counts = {
  recipeCount:    number
  inventoryCount: number
  employeeCount:  number
  orderCount:     number
  printerSet:     boolean
  shopInfoSet:    boolean
  ready:          boolean
}

const ANIM = `
@keyframes cl-shine { 0%,100%{opacity:.4} 50%{opacity:.75} }
@keyframes cl-pop { 0%{transform:scale(.95);opacity:0} 100%{transform:scale(1);opacity:1} }
@keyframes cl-celebrate { 0%,100%{background-color:transparent} 50%{background-color:${tint(OK, 12)}} }
`

export function GettingStartedChecklist() {
  const [counts,    setCounts]    = useState<Counts | null>(null)
  const [hidden,    setHidden]    = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [allDone,   setAllDone]   = useState(false)
  const [loadErr,   setLoadErr]   = useState('')
  const collapseTimer             = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(() => {
    let printer = false
    try { printer = JSON.parse(localStorage.getItem('pos_last_print_info') || 'null')?.result === 'success' } catch { /* corrupt: not done */ }

    Promise.all([
      authClient.from('recipes').select('id', { count: 'exact', head: true }),
      authClient.from('inventory').select('id', { count: 'exact', head: true }),
      authClient.from('employees').select('id', { count: 'exact', head: true }),
      authClient.from('orders').select('id', { count: 'exact', head: true }),
      supabase.rpc('get_site_settings'),
      // the same rule as the readiness page itself: a single bill does not make a shop ready
      runHealthCheck(),
    ]).then(([r, inv, emp, ord, site, health]) => {
      const failed = [r, inv, emp, ord, site].find(res => res.error)
      // unread is not "not done yet"; a failed count (HEAD) comes back without a message
      if (failed?.error) { setLoadErr(dbErrorText(failed.error) || 'ระบบไม่ตอบ'); return }
      setLoadErr('')
      const ss = (site.data && typeof site.data === 'object' ? site.data : {}) as Record<string, unknown>
      const filled = (k: string) => typeof ss[k] === 'string' && (ss[k] as string).trim() !== ''
      setCounts({
        recipeCount:    r.count   ?? 0,
        inventoryCount: inv.count ?? 0,
        employeeCount:  emp.count ?? 0,
        orderCount:     ord.count ?? 0,
        printerSet:     printer,
        ready:          health.ready,
        shopInfoSet:    filled('shop_name') && filled('shop_address') && filled('shop_phone'),
      })
    }).catch(e => setLoadErr(dbErrorText(e)))
  }, [])

  useEffect(() => {
    if (localStorage.getItem(LS_HIDDEN))    { setHidden(true);    return }
    if (localStorage.getItem(LS_COLLAPSED)) { setCollapsed(true) }
    load()
    return () => { if (collapseTimer.current) clearTimeout(collapseTimer.current) }
  }, [load])

  useEffect(() => {
    if (!counts) return
    const done = buildTasks(counts).every(t => t.done)
    if (done && !allDone) {
      setAllDone(true)
      collapseTimer.current = setTimeout(() => {
        localStorage.setItem(LS_HIDDEN, '1')
        setHidden(true)
      }, 4000)
    }
  }, [counts, allDone])

  if (hidden) return null
  if (loadErr) return <LoadError what="รายการเริ่มต้นใช้งาน" error={loadErr} onRetry={load} />
  if (!counts) return null

  const tasks = buildTasks(counts)
  const doneCount = tasks.filter(t => t.done).length
  const pct = Math.round((doneCount / tasks.length) * 100)

  const hide = () => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current)
    localStorage.setItem(LS_HIDDEN, '1')
    setHidden(true)
  }

  const toggleCollapse = () => {
    const next = !collapsed
    setCollapsed(next)
    if (next) localStorage.setItem(LS_COLLAPSED, '1')
    else localStorage.removeItem(LS_COLLAPSED)
  }

  return (
    <div style={{
      backgroundColor: allDone ? 'color-mix(in srgb, var(--site-ok) 6%, transparent)' : 'var(--site-card)',
      border: `1px solid ${allDone ? 'color-mix(in srgb, var(--site-ok) 30%, transparent)' : 'color-mix(in srgb, var(--site-river) 20%, transparent)'}`,
      borderRadius: 14, overflow: 'hidden',
      animation: allDone ? 'cl-celebrate 1.5s ease-in-out' : 'cl-pop 0.2s ease-out',
    }}>
      <style>{ANIM}</style>

      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '16px 20px', cursor: 'pointer',
        borderBottom: collapsed ? 'none' : '1px solid var(--site-line)',
      }} onClick={toggleCollapse}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 20 }}>{allDone ? '🎉' : '🚀'}</span>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: allDone ? OK : 'var(--site-text)', marginBottom: 2 }}>
              {allDone ? 'ยินดีด้วย! ร้านพร้อมขายแล้ว' : 'เริ่มต้นใช้งาน'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>
              {doneCount}/{tasks.length} รายการ
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Progress bar */}
          <div style={{ width: 100, height: 6, backgroundColor: 'var(--site-raised)', borderRadius: 3 }}>
            <div style={{
              height: '100%', borderRadius: 3,
              width: `${pct}%`,
              backgroundColor: allDone ? OK : MAIN,
              transition: 'width 0.4s ease',
            }} />
          </div>
          <span style={{ fontSize: 12, color: 'var(--site-sec)', minWidth: 32 }}>{pct}%</span>
          <span style={{ color: 'var(--site-sec)', fontSize: 16, lineHeight: 1 }}>
            {collapsed ? '▼' : '▲'}
          </span>
        </div>
      </div>

      {/* Task list */}
      {!collapsed && (
        <div style={{ padding: '4px 0 8px' }}>
          {tasks.map((task, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 14,
              padding: '10px 20px',
              opacity: task.done ? 0.6 : 1,
              transition: 'opacity 0.2s',
            }}>
              <div style={{
                width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                border: `2px solid ${task.done ? OK : 'var(--site-line)'}`,
                backgroundColor: task.done ? OK : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, color: '#fff',
                transition: 'all 0.2s',
              }}>
                {task.done ? '✓' : ''}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span style={{
                  fontSize: 13, color: task.done ? 'var(--site-sec)' : 'var(--site-text)',
                  textDecoration: task.done ? 'line-through' : 'none',
                  fontWeight: task.star && !task.done ? 600 : 400,
                }}>
                  {task.label}
                  {task.star && !task.done && <span style={{ marginLeft: 6, fontSize: 14 }}>⭐</span>}
                </span>
              </div>
              {!task.done && task.href && (
                <a className="cafe-tap" href={task.href} style={{
                  flexShrink: 0, padding: '5px 12px', borderRadius: 6,
                  border: '1px solid color-mix(in srgb, var(--site-river) 30%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--site-river) 8%, transparent)',
                  color: MAIN, fontSize: 12, fontWeight: 600, textDecoration: 'none',
                }}>
                  ทำเลย →
                </a>
              )}
            </div>
          ))}
          <div style={{ padding: '6px 20px 4px', textAlign: 'right' }}>
            <button onClick={hide} style={{
              background: 'none', border: 'none', color: 'var(--site-sec)',
              fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
              textDecoration: 'underline',
            }}>
              ซ่อน
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function buildTasks(c: Counts) {
  return [
    { label: 'กรอกชื่อร้าน ที่อยู่ และเบอร์โทร', done: c.shopInfoSet,       href: '/cafe?tab=settings',      star: false },
    { label: 'เพิ่มเมนูเริ่มต้น (หรือใช้ชุดสำเร็จ)', done: c.recipeCount >= 1, href: '/cafe/templates',        star: false },
    { label: 'พิมพ์ใบเสร็จได้ (เครื่องนี้)',     done: c.printerSet,           href: '/pos',                    star: false },
    { label: 'เพิ่มเมนูครบ 10 รายการ',         done: c.recipeCount >= 10,   href: '/cafe/import',            star: false },
    { label: 'เพิ่มสต็อกวัตถุดิบ',             done: c.inventoryCount >= 1, href: '/cafe?tab=stock',         star: false },
    { label: 'เพิ่มพนักงาน (PIN)',             done: c.employeeCount >= 1,  href: '/shop/team/employees',    star: false },
    { label: 'ตรวจสอบความพร้อมก่อนเปิดร้าน',   done: c.ready,     href: '/cafe/health-check',      star: true  },
    { label: 'ทดสอบออเดอร์แรก (Test Mode)',    done: c.orderCount >= 1,     href: '/pos',                    star: false },
  ]
}
