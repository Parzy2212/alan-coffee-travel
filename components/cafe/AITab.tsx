'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AI_ANALYST_URL, SUPABASE_ANON_KEY, SUPABASE_URL, SettingsToggle, type QueuePerf, type StaffAnalytics, type StaffToday, type StockDetail } from '@/components/cafe/shared'
import { supabase } from '@/lib/supabase'
import { authClient, dbErrorText } from '@/lib/supabase-auth'
import { BAD, CARD, CTL, LINE, MAIN, OK, WARN, tint } from '@/lib/site-colors'
import { fetchSalesSummary, laoDate, marginPct, type SalesSummary } from '@/lib/sales-summary'

type Alert = {
  id: string; type: string; severity: 'low' | 'medium' | 'high' | 'critical'
  message: string; data: Record<string, unknown> | null
  created_at: string; acknowledged_at: string | null; status: string
}

// ─── AI Tab ───────────────────────────────────────────────────────────────────

type AlanInsight = {
  id: string; date: string; type: string
  priority: 'high' | 'medium' | 'low'
  observation: string; recommendation: string
  required_investment: number; expected_outcome: string | null
  action_steps: string[]; status: string; created_at: string
}

type AlanQuest = {
  id: string; type: 'daily' | 'weekly' | 'special'
  category: 'inventory' | 'marketing' | 'upsell' | 'customer' | 'staff' | 'cost'
  title: string; description: string
  action_steps: string[]
  estimated_reward_lak: number; estimated_outcome: string | null
  required_investment_lak: number
  difficulty: 'easy' | 'medium' | 'hard'
  expires_at: string | null; status: string
  accepted_at: string | null; completed_at: string | null
  actual_outcome_lak: number | null; created_at: string
}

// Markdown inline renderer — bold (**text**) support
function renderInlineMd(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**')
          ? <strong key={i} style={{ fontWeight: 700, color: 'var(--site-text)' }}>{p.slice(2, -2)}</strong>
          : <span key={i}>{p}</span>
      )}
    </>
  )
}

// Block-level markdown renderer — headers, bullets, numbered lists
function renderMdContent(text: string) {
  return text.split('\n').map((line, i) => {
    const num = line.match(/^(\d+)\.\s(.+)$/)
    if (num) return (
      <div key={i} style={{ display: 'flex', gap: 8, marginLeft: 4, marginBottom: 2 }}>
        <span style={{ color: MAIN, minWidth: 22, flexShrink: 0 }}>{num[1]}.</span>
        <span>{renderInlineMd(num[2])}</span>
      </div>
    )
    if (line.startsWith('- ') || line.startsWith('* ')) return (
      <div key={i} style={{ display: 'flex', gap: 8, marginLeft: 4, marginBottom: 2 }}>
        <span style={{ color: MAIN, flexShrink: 0 }}>•</span>
        <span>{renderInlineMd(line.slice(2))}</span>
      </div>
    )
    if (line.startsWith('### ')) return (
      <div key={i} style={{ fontWeight: 700, color: MAIN, marginTop: 10, marginBottom: 4, fontSize: 13 }}>
        {renderInlineMd(line.slice(4))}
      </div>
    )
    if (line.startsWith('## ')) return (
      <div key={i} style={{ fontWeight: 700, color: MAIN, marginTop: 12, marginBottom: 5, fontSize: 14 }}>
        {renderInlineMd(line.slice(3))}
      </div>
    )
    if (line.trim() === '') return <div key={i} style={{ height: 5 }} />
    return <div key={i} style={{ marginBottom: 1 }}>{renderInlineMd(line)}</div>
  })
}

// ─── AlertsSection ────────────────────────────────────────────────────────────

const SEV_COLOR: Record<string, string> = { critical: 'var(--site-bad)', high: 'var(--site-bad)', medium: 'var(--site-warn)', low: 'var(--site-ok)' }

const SEV_LABEL: Record<string, string> = { critical: 'วิกฤต', high: 'สูง', medium: 'กลาง', low: 'ต่ำ' }

function AlertsSection() {
  const [alerts,    setAlerts]    = useState<Alert[]>([])
  const [loading,   setLoading]   = useState(true)
  const [showAll,   setShowAll]   = useState(false)
  const [noTable,   setNoTable]   = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await authClient
      .from('alerts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if ((error as { code?: string } | null)?.code === '42P01') { setNoTable(true); setLoading(false); return }
    setAlerts((data as Alert[] | null) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function acknowledge(id: string) {
    await authClient.from('alerts').update({ status: 'acknowledged', acknowledged_at: new Date().toISOString() }).eq('id', id)
    setAlerts(as => as.map(a => a.id === id ? { ...a, status: 'acknowledged', acknowledged_at: new Date().toISOString() } : a))
  }

  const active = alerts.filter(a => a.status === 'active')
  const shown  = showAll ? alerts : alerts.filter(a => a.status === 'active')

  if (noTable) return (
    <div style={{ padding: '30px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${LINE}`, color: 'var(--site-sec)', fontSize: 13 }}>
      🚨 ยังไม่มีตาราง alerts — กรุณา run SQL migration ก่อน
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--site-text)' }}>การแจ้งเตือน</span>
          {active.length > 0 && (
            <span style={{ marginLeft: 8, padding: '1px 8px', borderRadius: 99, backgroundColor: tint(BAD, 13), color: BAD, fontSize: 11, fontWeight: 700 }}>{active.length} ใหม่</span>
          )}
        </div>
        <button onClick={() => setShowAll(v => !v)}
          style={{ fontSize: 12, color: 'var(--site-sec)', background: 'none', border: 'none', cursor: 'pointer' }}>
          {showAll ? 'ซ่อนที่รับทราบแล้ว' : 'ดูทั้งหมด'}
        </button>
      </div>

      {loading ? (
        [1,2].map(k => <div key={k} style={{ height: 80, borderRadius: 12, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : shown.length === 0 ? (
        <div style={{ padding: '30px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 12, border: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 28, marginBottom: 8 }}>✅</div>
          <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>ไม่มีการแจ้งเตือนที่รอดำเนินการ</div>
        </div>
      ) : (
        shown.map(alert => {
          const sc  = SEV_COLOR[alert.severity] ?? WARN
          const acked = alert.status === 'acknowledged'
          return (
            <div key={alert.id} style={{ padding: '14px 18px', borderRadius: 12, backgroundColor: CARD, border: `1px solid ${acked ? LINE : tint(sc, 27)}`, opacity: acked ? 0.55 : 1, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <div style={{ flexShrink: 0, marginTop: 2 }}>
                <span style={{ padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700, color: sc, backgroundColor: tint(sc, 9) }}>
                  {SEV_LABEL[alert.severity] ?? alert.severity}
                </span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: acked ? 'var(--site-sec)' : 'var(--site-text)', lineHeight: 1.6, marginBottom: 4 }}>{alert.message}</div>
                <div style={{ fontSize: 11, color: 'var(--site-sec)' }}>
                  {new Date(alert.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Vientiane', dateStyle: 'short', timeStyle: 'short' })}
                  {acked && <span style={{ marginLeft: 8 }}>· รับทราบแล้ว</span>}
                </div>
              </div>
              {!acked && (
                <button onClick={() => void acknowledge(alert.id)}
                  style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 7, border: `1px solid ${LINE}`, backgroundColor: 'transparent', color: 'var(--site-sec)', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  รับทราบ ✓
                </button>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}

// ─── QuestsSection ────────────────────────────────────────────────────────────

const QUEST_CATEGORY_ICON: Record<string, string> = {
  inventory: '📦', marketing: '📣', upsell: '💵', customer: '👥', staff: '👤', cost: '💰',
}

const QUEST_CATEGORY_LABEL: Record<string, string> = {
  inventory: 'สต็อก', marketing: 'การตลาด', upsell: 'อัพเซลล์', customer: 'ลูกค้า', staff: 'พนักงาน', cost: 'ต้นทุน',
}

const QUEST_DIFF_COLOR: Record<string, string> = { easy: 'var(--site-ok)', medium: 'var(--site-warn)', hard: 'var(--site-bad)' }

const QUEST_DIFF_LABEL: Record<string, string> = { easy: '🟢 ง่าย', medium: '🟡 ปานกลาง', hard: '🔴 ยาก' }

function QuestsSection() {
  const [quests,     setQuests]     = useState<AlanQuest[]>([])
  const [loading,    setLoading]    = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genMsg,     setGenMsg]     = useState('')
  const [expanded,   setExpanded]   = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<'all' | 'daily' | 'weekly'>('all')
  const [catFilter,  setCatFilter]  = useState<string>('all')
  const [completing, setCompleting] = useState<string | null>(null)
  const [actualInput, setActualInput] = useState('')
  const [celebrate,  setCelebrate]  = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await authClient
      .from('alan_quests')
      .select('*')
      .in('status', ['active', 'accepted', 'in_progress', 'completed'])
      .order('created_at', { ascending: false })
    setQuests((data as AlanQuest[] | null) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function generate() {
    setGenerating(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-quests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      if (data.ok) { setGenMsg(`✓ สร้าง ${data.count} เควส`); await load() }
      else setGenMsg(`ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenerating(false)
  }

  async function acceptQuest(id: string) {
    await authClient.from('alan_quests').update({ status: 'in_progress', accepted_at: new Date().toISOString() }).eq('id', id)
    setQuests(qs => qs.map(q => q.id === id ? { ...q, status: 'in_progress', accepted_at: new Date().toISOString() } : q))
  }

  async function completeQuest(id: string, actualLak: number) {
    await authClient.from('alan_quests').update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      actual_outcome_lak: actualLak,
    }).eq('id', id)
    setQuests(qs => qs.map(q => q.id === id ? { ...q, status: 'completed', actual_outcome_lak: actualLak } : q))
    setCelebrate(id)
    setCompleting(null)
    setActualInput('')
    setTimeout(() => setCelebrate(null), 3000)
  }

  async function rejectQuest(id: string) {
    await authClient.from('alan_quests').update({ status: 'rejected' }).eq('id', id)
    setQuests(qs => qs.filter(q => q.id !== id))
  }

  const CATS = ['all', 'inventory', 'marketing', 'upsell', 'customer', 'staff', 'cost']

  const visible = quests.filter(q => {
    if (typeFilter !== 'all' && q.type !== typeFilter) return false
    if (catFilter  !== 'all' && q.category !== catFilter) return false
    return true
  })

  const doneCount = quests.filter(q => q.status === 'completed').length
  const totalReward = quests.filter(q => q.status === 'completed' && q.actual_outcome_lak)
    .reduce((sum, q) => sum + (q.actual_outcome_lak ?? 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--site-text)' }}>เควสวันนี้ — Alan AI</div>
          <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 2 }}>ภารกิจที่ทำได้จริง วัดผลได้ อิงข้อมูลร้านจริง</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? OK : BAD }}>{genMsg}</span>}
          <button onClick={() => void generate()} disabled={generating}
            style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${tint(MAIN, 27)}`, backgroundColor: tint(MAIN, 7), color: MAIN, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: generating ? 0.5 : 1 }}>
            {generating ? 'กำลังสร้าง...' : '🔄 สร้างเควส'}
          </button>
        </div>
      </div>

      {/* Stats row */}
      {doneCount > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ padding: '10px 16px', borderRadius: 10, backgroundColor: tint(OK, 9), border: `1px solid ${tint(OK, 20)}`, fontSize: 12, color: OK }}>
            ✓ เสร็จแล้ว {doneCount} เควส
          </div>
          {totalReward > 0 && (
            <div style={{ padding: '10px 16px', borderRadius: 10, backgroundColor: tint(MAIN, 9), border: `1px solid ${tint(MAIN, 20)}`, fontSize: 12, color: MAIN }}>
              💰 กำไรจริง {totalReward.toLocaleString()} ₭
            </div>
          )}
        </div>
      )}

      {/* Type filter */}
      <div style={{ display: 'flex', gap: 6 }}>
        {(['all', 'daily', 'weekly'] as const).map(t => (
          <button key={t} onClick={() => setTypeFilter(t)}
            style={{ padding: '6px 14px', borderRadius: 8, border: `1px solid ${typeFilter === t ? MAIN : LINE}`, backgroundColor: typeFilter === t ? tint(MAIN, 9) : 'transparent', color: typeFilter === t ? MAIN : 'var(--site-sec)', fontSize: 12, cursor: 'pointer' }}>
            {t === 'all' ? 'ทั้งหมด' : t === 'daily' ? 'วันนี้' : 'สัปดาห์นี้'}
          </button>
        ))}
      </div>

      {/* Category filter */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {CATS.map(c => (
          <button key={c} onClick={() => setCatFilter(c)}
            style={{ padding: '5px 12px', borderRadius: 7, border: `1px solid ${catFilter === c ? MAIN : LINE}`, backgroundColor: catFilter === c ? tint(MAIN, 9) : 'transparent', color: catFilter === c ? MAIN : 'var(--site-sec)', fontSize: 11, cursor: 'pointer' }}>
            {c === 'all' ? 'ทั้งหมด' : `${QUEST_CATEGORY_ICON[c]} ${QUEST_CATEGORY_LABEL[c]}`}
          </button>
        ))}
      </div>

      {/* Quest cards */}
      {loading ? (
        [1,2,3].map(k => <div key={k} style={{ height: 170, borderRadius: 14, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : visible.length === 0 ? (
        <div style={{ padding: '50px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>🎯</div>
          <div style={{ fontSize: 14, color: 'var(--site-sec)', marginBottom: 6 }}>ยังไม่มีเควส</div>
          <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>กด &quot;สร้างเควส&quot; เพื่อให้ Alan วิเคราะห์และสร้างภารกิจวันนี้</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {visible.map(q => {
            const isExp      = expanded === q.id
            const steps      = Array.isArray(q.action_steps) ? q.action_steps as string[] : []
            const isDone     = q.status === 'completed'
            const isActive   = q.status === 'in_progress' || q.status === 'accepted'
            const diffColor  = QUEST_DIFF_COLOR[q.difficulty] ?? MAIN
            const isCelebrating = celebrate === q.id
            const isCompleting  = completing === q.id

            return (
              <div key={q.id} style={{
                padding: 20, borderRadius: 14, backgroundColor: CARD,
                border: `1px solid ${isDone ? tint(OK, 27) : isActive ? tint(MAIN, 27) : LINE}`,
                opacity: isDone ? 0.8 : 1,
                transition: 'all 0.3s ease',
                position: 'relative',
                overflow: 'hidden',
              }}>
                {/* Celebration overlay */}
                {isCelebrating && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: tint(OK, 13), borderRadius: 14, zIndex: 10, fontSize: 40, animation: 'pulse 0.5s ease' }}>
                    🎉
                  </div>
                )}

                {/* Header row */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 18 }}>{QUEST_CATEGORY_ICON[q.category] ?? '🎯'}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: diffColor, backgroundColor: tint(diffColor, 9), padding: '2px 10px', borderRadius: 99 }}>
                      {QUEST_DIFF_LABEL[q.difficulty] ?? q.difficulty}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--site-sec)', backgroundColor: 'var(--site-card)', padding: '2px 8px', borderRadius: 6 }}>
                      {q.type === 'weekly' ? '📅 สัปดาห์' : '⚡ วันนี้'}
                    </span>
                    {isDone && <span style={{ fontSize: 11, color: OK, fontWeight: 700 }}>✓ เสร็จแล้ว</span>}
                    {isActive && !isDone && <span style={{ fontSize: 11, color: MAIN, fontWeight: 700 }}>⚡ กำลังทำ</span>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                    {q.estimated_reward_lak > 0 && (
                      <span style={{ fontSize: 12, color: OK, fontWeight: 700 }}>+{q.estimated_reward_lak.toLocaleString()} ₭</span>
                    )}
                    {q.required_investment_lak > 0 && (
                      <span style={{ fontSize: 11, color: WARN }}>ลงทุน {q.required_investment_lak.toLocaleString()} ₭</span>
                    )}
                  </div>
                </div>

                {/* Title + description */}
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--site-text)', marginBottom: 5 }}>{q.title}</div>
                <div style={{ fontSize: 13, color: 'var(--site-sec)', lineHeight: 1.6, marginBottom: 10 }}>{q.description}</div>

                {/* Estimated outcome */}
                {q.estimated_outcome && (
                  <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 12, fontStyle: 'italic' }}>
                    📈 {q.estimated_outcome}
                  </div>
                )}

                {/* Steps — collapsible */}
                {steps.length > 0 && isExp && (
                  <div style={{ marginBottom: 14, padding: '12px 16px', backgroundColor: 'var(--site-card)', borderRadius: 10, border: `1px solid ${LINE}` }}>
                    <div style={{ fontSize: 10, color: MAIN, fontWeight: 700, marginBottom: 8,  }}>ขั้นตอนปฏิบัติ</div>
                    {steps.map((step, si) => (
                      <div key={si} style={{ display: 'flex', gap: 8, marginBottom: 6, fontSize: 13, color: 'var(--site-sec)' }}>
                        <span style={{ color: MAIN, flexShrink: 0, minWidth: 22, fontWeight: 700 }}>{si + 1}.</span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Complete form */}
                {isCompleting && (
                  <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input aria-label="กำไรจริง (LAK)"
                      type="number"
                      placeholder="กำไรจริง (LAK)"
                      value={actualInput}
                      onChange={e => setActualInput(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${CTL}`, backgroundColor: 'var(--site-card)', color: 'var(--site-text)', fontSize: 13, width: 180 }}
                    />
                    <button onClick={() => void completeQuest(q.id, Number(actualInput) || 0)}
                      style={{ padding: '8px 16px', borderRadius: 8, border: 'none', backgroundColor: OK, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ยืนยัน ✓
                    </button>
                    <button onClick={() => { setCompleting(null); setActualInput('') }}
                      style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${LINE}`, backgroundColor: 'transparent', color: 'var(--site-sec)', fontSize: 12, cursor: 'pointer' }}>
                      ยกเลิก
                    </button>
                  </div>
                )}

                {/* Action buttons */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!isDone && !isActive && (
                    <button onClick={() => void acceptQuest(q.id)}
                      style={{ padding: '7px 18px', borderRadius: 8, border: 'none', backgroundColor: MAIN, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ลงมือทำ →
                    </button>
                  )}
                  {isActive && !isDone && !isCompleting && (
                    <button onClick={() => setCompleting(q.id)}
                      style={{ padding: '7px 16px', borderRadius: 8, border: 'none', backgroundColor: OK, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ทำเสร็จแล้ว ✓
                    </button>
                  )}
                  {steps.length > 0 && (
                    <button onClick={() => setExpanded(isExp ? null : q.id)}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${LINE}`, backgroundColor: 'transparent', color: 'var(--site-sec)', fontSize: 12, cursor: 'pointer' }}>
                      {isExp ? 'ซ่อน ▲' : 'ดูขั้นตอน ▾'}
                    </button>
                  )}
                  {!isDone && (
                    <button onClick={() => void rejectQuest(q.id)}
                      style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${tint(BAD, 20)}`, backgroundColor: 'transparent', color: BAD, fontSize: 12, cursor: 'pointer', opacity: 0.55 }}>
                      ข้าม
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── InsightsSection ──────────────────────────────────────────────────────────

function InsightsSection() {
  const [insights,   setInsights]   = useState<AlanInsight[]>([])
  const [loading,    setLoading]    = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genMsg,     setGenMsg]     = useState('')
  const [expanded,   setExpanded]   = useState<string | null>(null)

  const todayVN = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await authClient.from('alan_insights')
      .select('*').eq('date', todayVN).order('created_at', { ascending: true })
    setInsights((data as AlanInsight[] | null) ?? [])
    setLoading(false)
  }, [todayVN])

  useEffect(() => { void load() }, [load])

  async function generate() {
    setGenerating(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-insights`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      if (data.ok) { setGenMsg(`✓ สร้าง ${data.count} insights`); await load() }
      else setGenMsg(`ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenerating(false)
  }

  async function updateStatus(id: string, status: string) {
    await authClient.from('alan_insights').update({ status }).eq('id', id)
    setInsights(ins => ins.map(i => i.id === id ? { ...i, status } : i))
  }

  const PCOLOR = { high: BAD, medium: WARN, low: OK }
  const PLABEL = { high: 'สำคัญมาก', medium: 'ปานกลาง', low: 'ทั่วไป' }
  const TICON: Record<string, string> = { sales: '💰', stock: '📦', cash: '💵', margin: '📊', marketing: '📣', staff: '👥', general: '🔍' }

  const active   = insights.filter(i => i.status !== 'rejected')
  const rejCount = insights.filter(i => i.status === 'rejected').length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--site-text)' }}>Insights วันนี้ — {todayVN}</div>
          <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 2 }}>วิเคราะห์โดย Alan AI — constraint-aware (เงินสด / งบ / สต็อก)</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? OK : BAD }}>{genMsg}</span>}
          <button onClick={() => void generate()} disabled={generating}
            style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${tint(MAIN, 27)}`, backgroundColor: tint(MAIN, 7), color: MAIN, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: generating ? 0.5 : 1 }}>
            {generating ? 'กำลังวิเคราะห์...' : '🔄 สร้างใหม่'}
          </button>
        </div>
      </div>

      {loading ? (
        [1,2].map(k => <div key={k} style={{ height: 160, borderRadius: 14, backgroundColor: CARD, animation: 'pulse 1.5s infinite' }} />)
      ) : active.length === 0 ? (
        <div style={{ padding: '50px 20px', textAlign: 'center', backgroundColor: CARD, borderRadius: 14, border: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🤖</div>
          <div style={{ fontSize: 14, color: 'var(--site-sec)', marginBottom: 6 }}>ยังไม่มี Insights วันนี้</div>
          <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>กด &quot;สร้างใหม่&quot; เพื่อให้ Alan วิเคราะห์ข้อมูลล่าสุด</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {active.map(ins => {
            const pc   = PCOLOR[ins.priority] ?? MAIN
            const isExp = expanded === ins.id
            const done  = ins.status === 'accepted' || ins.status === 'completed'
            const steps = Array.isArray(ins.action_steps) ? ins.action_steps as string[] : []
            return (
              <div key={ins.id} style={{ padding: 20, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${tint(pc, 20)}`, opacity: done ? 0.72 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 18 }}>{TICON[ins.type] ?? '🔍'}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: pc, backgroundColor: tint(pc, 9), padding: '2px 10px', borderRadius: 99,  }}>
                      {PLABEL[ins.priority] ?? ins.priority}
                    </span>
                    {done && <span style={{ fontSize: 11, color: OK, fontWeight: 600 }}>✓ รับแล้ว</span>}
                  </div>
                  {ins.required_investment > 0 && (
                    <span style={{ fontSize: 11, color: WARN }}>💰 {ins.required_investment.toLocaleString()} ₭</span>
                  )}
                </div>
                <div style={{ fontSize: 13, color: 'var(--site-text)', lineHeight: 1.75, marginBottom: 7 }}>
                  <span style={{ color: MAIN, fontWeight: 600 }}>🔍 พบ: </span>{ins.observation}
                </div>
                <div style={{ fontSize: 13, color: 'var(--site-sec)', lineHeight: 1.75, marginBottom: 10 }}>
                  <span style={{ color: OK, fontWeight: 600 }}>💡 แนะนำ: </span>{ins.recommendation}
                </div>
                {ins.expected_outcome && (
                  <div style={{ fontSize: 12, color: 'var(--site-sec)', marginBottom: 12, fontStyle: 'italic' }}>
                    📈 {ins.expected_outcome}
                  </div>
                )}
                {isExp && steps.length > 0 && (
                  <div style={{ marginBottom: 14, padding: '12px 16px', backgroundColor: 'var(--site-card)', borderRadius: 10, border: `1px solid ${LINE}` }}>
                    <div style={{ fontSize: 10, color: MAIN, fontWeight: 700, marginBottom: 8,  }}>ขั้นตอนปฏิบัติ</div>
                    {steps.map((step, si) => (
                      <div key={si} style={{ display: 'flex', gap: 8, marginBottom: 5, fontSize: 13, color: 'var(--site-sec)' }}>
                        <span style={{ color: MAIN, flexShrink: 0, minWidth: 20 }}>{si + 1}.</span><span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!done && (
                    <button onClick={() => void updateStatus(ins.id, 'accepted')}
                      style={{ padding: '7px 16px', borderRadius: 8, border: 'none', backgroundColor: OK, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      ลงมือทำ ✓
                    </button>
                  )}
                  {ins.status === 'accepted' && (
                    <button onClick={() => void updateStatus(ins.id, 'completed')}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${tint(OK, 33)}`, backgroundColor: 'transparent', color: OK, fontSize: 12, cursor: 'pointer' }}>
                      ทำเสร็จแล้ว
                    </button>
                  )}
                  {steps.length > 0 && (
                    <button onClick={() => setExpanded(isExp ? null : ins.id)}
                      style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${LINE}`, backgroundColor: 'transparent', color: 'var(--site-sec)', fontSize: 12, cursor: 'pointer' }}>
                      {isExp ? 'ซ่อน ▲' : 'ดูรายละเอียด ▾'}
                    </button>
                  )}
                  {!done && (
                    <button onClick={() => void updateStatus(ins.id, 'rejected')}
                      style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${tint(BAD, 20)}`, backgroundColor: 'transparent', color: BAD, fontSize: 12, cursor: 'pointer', opacity: 0.6 }}>
                      ไม่สนใจ
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {rejCount > 0 && (
        <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--site-sec)' }}>
          {rejCount} insight ถูกซ่อน (ไม่สนใจ)
        </div>
      )}
    </div>
  )
}

// ─── ActionLogSection ─────────────────────────────────────────────────────────

function ActionLogSection() {
  const [logs,    setLogs]    = useState<AlanInsight[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    authClient.from('alan_insights')
      .select('*')
      .in('status', ['accepted', 'completed', 'rejected'])
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => { setLogs((data as AlanInsight[] | null) ?? []); setLoading(false) })
  }, [])

  const STATUS_C: Record<string, string> = { accepted: WARN, completed: OK, rejected: 'var(--site-sec)' }
  const STATUS_L: Record<string, string> = { accepted: 'รับแล้ว', completed: 'เสร็จแล้ว', rejected: 'ไม่สนใจ', new: 'ใหม่', viewed: 'เปิดดู' }
  const TICON: Record<string, string>    = { sales: '💰', stock: '📦', cash: '💵', margin: '📊', marketing: '📣', staff: '👥', general: '🔍' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 12, color: 'var(--site-sec)' }}>ประวัติ Insights ที่ดำเนินการแล้ว (60 รายการล่าสุด)</div>
      <div style={{ padding: 22, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${LINE}` }}>
        {loading ? (
          <div style={{ height: 80, borderRadius: 10, backgroundColor: 'var(--site-bg)', animation: 'pulse 1.5s infinite' }} />
        ) : logs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--site-sec)' }}>ยังไม่มีประวัติการดำเนินการ</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 500 }}>
              <thead>
                <tr style={{ fontSize: 10, color: 'var(--site-sec)',  }}>
                  {['วันที่', '', 'คำแนะนำ', 'ลงทุน (₭)', 'สถานะ'].map((h, i) => (
                    <th key={i} style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 500, borderBottom: `1px solid ${LINE}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map(ins => (
                  <tr key={ins.id} style={{ borderBottom: `1px solid ${LINE}` }}>
                    <td style={{ padding: '8px 10px', color: 'var(--site-sec)', fontSize: 11, whiteSpace: 'nowrap' }}>{ins.date}</td>
                    <td style={{ padding: '8px 10px', fontSize: 16 }}>{TICON[ins.type] ?? '🔍'}</td>
                    <td style={{ padding: '8px 10px', color: 'var(--site-sec)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ins.recommendation}</td>
                    <td style={{ padding: '8px 10px', color: WARN, fontVariantNumeric: 'tabular-nums' }}>{ins.required_investment > 0 ? ins.required_investment.toLocaleString() : '—'}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: STATUS_C[ins.status] ?? 'var(--site-sec)' }}>
                        {STATUS_L[ins.status] ?? ins.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── AISettingsSection ────────────────────────────────────────────────────────

function AISettingsSection() {
  const [enabled,       setEnabled]       = useState<boolean | null>(null)
  const [saving,        setSaving]        = useState(false)
  const [genInsight,    setGenInsight]    = useState(false)
  const [genQuest,      setGenQuest]      = useState(false)
  const [genMsg,        setGenMsg]        = useState('')
  const [toggleError,   setToggleError]   = useState('')

  // The anon table policy doesn't expose this key, so read it through get_site_settings
  useEffect(() => {
    supabase.rpc('get_site_settings').then(({ data, error }) => {
      if (error || !data) { setToggleError(`โหลดค่าไม่สำเร็จ${error ? ` (${dbErrorText(error)})` : ''}`); return }
      setEnabled((data as Record<string, string | null>).alan_insights_enabled === 'true')
    }, () => setToggleError('โหลดค่าไม่สำเร็จ — เชื่อมต่อไม่ได้'))
  }, [])

  async function toggleEnabled(v: boolean) {
    if (saving) return
    setSaving(true); setToggleError('')
    try {
      const { error } = await authClient.rpc('update_site_setting', { p_key: 'alan_insights_enabled', p_value: v ? 'true' : 'false' })
      if (error) setToggleError(`บันทึกไม่สำเร็จ (${dbErrorText(error)})`)
      else setEnabled(v)
    } catch {
      setToggleError('บันทึกไม่สำเร็จ — เชื่อมต่อไม่ได้')
    } finally {
      setSaving(false)
    }
  }

  async function generateInsights() {
    setGenInsight(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-insights`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      setGenMsg(data.ok ? `✓ สร้าง ${data.count} insights เรียบร้อย` : `ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenInsight(false)
  }

  async function generateQuests() {
    setGenQuest(true); setGenMsg('')
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/alan-quests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ source: 'manual' }),
      })
      const data = await res.json() as { ok: boolean; count?: number; error?: string }
      setGenMsg(data.ok ? `✓ สร้าง ${data.count} เควส เรียบร้อย` : `ผิดพลาด: ${data.error ?? 'unknown'}`)
    } catch (e) { setGenMsg(`Error: ${String(e)}`) }
    setGenQuest(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
      <div style={{ padding: 22, borderRadius: 14, backgroundColor: CARD, border: `1px solid ${LINE}` }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 18, color: 'var(--site-text)' }}>ตั้งค่า Alan AI</div>
        {enabled !== null && (
          <SettingsToggle
            value={enabled}
            onChange={v => void toggleEnabled(v)}
            label={saving ? 'กำลังบันทึก...' : 'สร้าง Insights อัตโนมัติ'}
            sub="ทุกวัน 02:00 (เวลาลาว) — ต้องการ pg_cron + alan-insights deployed"
          />
        )}
        {toggleError && <div style={{ marginTop: 8, fontSize: 12, color: BAD }}>{toggleError}</div>}
        <div style={{ marginTop: 20, padding: '12px 16px', backgroundColor: 'var(--site-card)', borderRadius: 10, fontSize: 12, color: 'var(--site-sec)', lineHeight: 1.8 }}>
          Alan AI วิเคราะห์โดยคำนึงถึง:<br />
          • เงินสดในมือ (real-time)<br />
          • งบประมาณคงเหลือในแต่ละหมวด<br />
          • สต็อกวิกฤต / ใกล้หมด<br />
          • กำไรต่ำกว่าเกณฑ์<br />
          • เมนูขายน้อย / ขายดี 7-30 วัน
        </div>
        <div style={{ marginTop: 18, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button onClick={() => void generateInsights()} disabled={genInsight || genQuest}
            style={{ padding: '10px 18px', borderRadius: 8, border: `1px solid ${tint(MAIN, 27)}`, backgroundColor: tint(MAIN, 7), color: MAIN, fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: genInsight ? 0.6 : 1 }}>
            {genInsight ? 'กำลังวิเคราะห์...' : '🔄 สร้าง Insights ตอนนี้'}
          </button>
          <button onClick={() => void generateQuests()} disabled={genInsight || genQuest}
            style={{ padding: '10px 18px', borderRadius: 8, border: 'none', backgroundColor: MAIN, color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: genQuest ? 0.6 : 1 }}>
            {genQuest ? 'กำลังสร้าง...' : '🎯 สร้าง Quests ตอนนี้'}
          </button>
          {genMsg && <span style={{ fontSize: 12, color: genMsg.startsWith('✓') ? OK : BAD }}>{genMsg}</span>}
        </div>
      </div>
    </div>
  )
}

// ─── ChatSection ──────────────────────────────────────────────────────────────

function ChatSection() {
  type Msg = { role: 'user' | 'assistant'; content: string; ts: number }
  const [messages,   setMessages]   = useState<Msg[]>([])
  const [input,      setInput]      = useState('')
  const [loading,    setLoading]    = useState(false)
  const [context,    setContext]    = useState('')
  const [ctxLoading, setCtxLoading] = useState(true)
  const [copied,     setCopied]     = useState<number | null>(null)
  const bottomRef    = useRef<HTMLDivElement>(null)
  const briefingSent = useRef(false)

  const PRESETS = [
    '🔥 วิเคราะห์ภาพรวมวันนี้',
    '📉 อะไรที่ต้องแก้ไขด่วน?',
    '💰 จะเพิ่มรายได้ยังไง?',
    '🛒 สั่งซื้อวัตถุดิบอะไรดี?',
    '👥 ทีมงานเป็นยังไงบ้าง?',
    '📅 วางแผนสัปดาห์หน้า',
  ]

  useEffect(() => {
    async function loadCtx() {
      const now     = new Date()
      const today   = now.toLocaleDateString('en-CA',  { timeZone: 'Asia/Vientiane' })
      const timeStr = now.toLocaleTimeString('th-TH',  { timeZone: 'Asia/Vientiane', hour: '2-digit', minute: '2-digit' })
      const dayName = now.toLocaleDateString('th-TH',  { timeZone: 'Asia/Vientiane', weekday: 'long' })
      const dow     = now.toLocaleDateString('en-US',  { timeZone: 'Asia/Vientiane', weekday: 'short' })
      const isWeekend = dow === 'Sat' || dow === 'Sun'

      // a failed read must reach the AI as "no data": a 0 would be read as a fact
      const readSales = (from: string, to: string) => fetchSalesSummary(from, to)
        .then(data => ({ data, error: null }), (e: unknown) => ({ data: null, error: e instanceof Error ? e.message : String(e) }))
      const [tRes, yRes, s30Res, sdRes, stRes, saRes, qRes, cashRes, budgetRes] = await Promise.all([
        readSales(laoDate(), laoDate()),
        readSales(laoDate(1), laoDate(1)),
        readSales(laoDate(29), laoDate()),
        authClient.rpc('get_stock_detail'),
        authClient.rpc('get_staff_today_status'),
        authClient.rpc('get_staff_analytics'),
        authClient.rpc('get_queue_performance', { p_days: 1 }),
        authClient.rpc('get_current_cash_balance'),
        authClient.rpc('get_budget_summary'),
      ])

      const stock      = (sdRes.data as StockDetail[] ) ?? []
      const staffToday = (stRes.data as StaffToday[]  ) ?? []
      const staffAna   = (saRes.data as StaffAnalytics[]) ?? []
      const queue      = qRes.data  as QueuePerf      | null
      const cashBalance = cashRes.error ? null : Number(cashRes.data)
      type BudgetRow2 = { category: string; monthly_budget_lak: number; spent_this_month: number }
      const budgets2   = (budgetRes.data as BudgetRow2[]) ?? []
      const mktBudget2 = budgets2.find(b => b.category === 'การตลาด')
      const mktRemaining2 = mktBudget2 ? Math.max(0, mktBudget2.monthly_budget_lak - mktBudget2.spent_this_month) : null

      const noData = (what: string, why: string) => `ไม่มีข้อมูล: โหลด${what}ไม่ได้ (${why}) ห้ามถือว่าเป็น 0`
      const profitText = (s: SalesSummary) => {
        const pct = marginPct(s)
        if (s.profit === null) return s.bills === 0 ? 'ยังไม่มีการขาย' : 'ไม่มีข้อมูลต้นทุน'
        return `${s.profit.toLocaleString()} LAK${pct === null ? '' : ` (${pct.toFixed(1)}%)`}`
          + (s.items_without_cost > 0 ? ` ไม่รวม ${s.items_without_cost} รายการที่ไม่มีข้อมูลต้นทุน` : '')
      }
      const menuLine = (m: SalesSummary['menus'][number], i: number) =>
        `${i + 1}. ${m.product_name}: ${m.qty}แก้ว | ${m.net.toLocaleString()}LAK | Margin ${marginPct(m) === null ? 'ไม่มีข้อมูล' : `${marginPct(m)?.toFixed(1)}%`}`
      const menuLines = (pick: (menus: SalesSummary['menus']) => SalesSummary['menus']) =>
        s30Res.data ? pick(s30Res.data.menus).map(menuLine) : [noData('ยอดขายเมนู', s30Res.error)]

      const lowStock   = stock.filter(s => s.reorder_point != null && s.current_qty <= s.reorder_point)
      const presentStaff = staffToday.filter(s => s.clock_in)
      const lateStaff    = staffToday.filter(s => s.late_minutes && s.late_minutes > 0)
      const topPerformer = [...staffAna].sort((a, b) => b.total_orders - a.total_orders)[0]

      const lines = [
        `=== ALAN CAFE — BUSINESS INTELLIGENCE REPORT ===`,
        `วันที่: ${today} (${dayName})${isWeekend ? ' [วันหยุดสุดสัปดาห์]' : ' [วันธรรมดา]'}`,
        `เวลา: ${timeStr} ICT (เวลาลาว, ร้านอยู่แขวงอัตตะปือ)`,
        ``,
        `=== ⚠️ FINANCIAL CONSTRAINTS (HARD LIMITS) ===`,
        cashRes.error || cashBalance === null
          ? noData('เงินสดในมือ', cashRes.error ? dbErrorText(cashRes.error) : 'ไม่มีค่า')
          : `เงินสดในมือ: ${cashBalance.toLocaleString()} LAK${cashBalance < 1000000 ? ' ⚠️ ต่ำมาก — แนะนำเฉพาะวิธีฟรีหรือต้นทุนต่ำ' : ''}`,
        budgetRes.error
          ? noData('งบประมาณ', dbErrorText(budgetRes.error))
          : mktRemaining2 != null ? `งบการตลาดคงเหลือ: ${mktRemaining2.toLocaleString()} LAK` : '',
        `ห้ามแนะนำใช้เงินเกินเงินสดในมือ`,
        ``,
        `=== ยอดขายวันนี้ ===`,
        ...(tRes.data
          ? [
              `ยอดขายหลังหักส่วนลด: ${tRes.data.net.toLocaleString()} LAK (ส่วนลด ${tRes.data.discount.toLocaleString()} LAK)`,
              `Orders: ${tRes.data.bills} บิล | Items: ${tRes.data.items}`,
              `กำไรขั้นต้น: ${profitText(tRes.data)}`,
            ]
          : [noData('ยอดขายวันนี้', tRes.error)]),
        yRes.data
          ? `เมื่อวาน: ${yRes.data.net.toLocaleString()} LAK${tRes.data && yRes.data.net > 0 ? ` (เปลี่ยนแปลง: ${((tRes.data.net - yRes.data.net) / yRes.data.net * 100).toFixed(1)}%)` : ''}`
          : noData('ยอดขายเมื่อวาน', yRes.error),
        ``,
        `=== เมนูขายดีสุด 30 วัน — Top 10 ===`,
        ...menuLines(menus => menus.slice(0, 10)),
        ``,
        `=== เมนูขายน้อย — Bottom 5 (ผู้สมัครถูกตัดออก) ===`,
        ...menuLines(menus => menus.filter(m => m.recipe_id !== null).reverse().slice(0, 5)),
        ``,
        `=== สต็อกวิกฤต (ต่ำกว่า Reorder Point) ===`,
        sdRes.error
          ? noData('สต็อก', dbErrorText(sdRes.error))
          : lowStock.length > 0
          ? lowStock.map(s =>
              `- ${s.name}: ${s.current_qty}${s.unit} / reorder:${s.reorder_point} | หมดใน ~${s.days_until_empty ?? '?'} วัน | ซัพพลายเออร์: ${s.supplier ?? 'ไม่มี'}`
            ).join('\n')
          : 'สต็อกทุกรายการอยู่ในระดับปกติ',
        ``,
        `=== พนักงานวันนี้ ===`,
        // without the data, "0 / 0 present, nobody late" would be read by the AI as fact
        ...(stRes.error
          ? [noData('การลงเวลาวันนี้', dbErrorText(stRes.error))]
          : [
              `เข้างาน: ${presentStaff.length} / ${staffToday.length} คน`,
              lateStaff.length > 0
                ? `มาสาย: ${lateStaff.map(s => `${s.name_th ?? s.name} (${s.late_minutes}นาที)`).join(', ')}`
                : 'ไม่มีพนักงานมาสาย',
            ]),
        saRes.error
          ? noData('สถิติพนักงาน 30 วัน', dbErrorText(saRes.error))
          : topPerformer
            ? `Top performer 30วัน: ${topPerformer.name} — ${topPerformer.total_orders} orders, ${topPerformer.punctuality_pct?.toFixed(0)}% punctuality`
            : '',
        ``,
        `=== คิว ===`,
        qRes.error
          ? noData('คิว', dbErrorText(qRes.error))
          : queue
          ? `Peak hour: ${queue.peak_hour}:00 | Orders/ชั่วโมง: ${queue.orders_per_hour?.toFixed(1)}`
          : 'ไม่มีข้อมูลคิววันนี้',
        ``,
        `=== Finance 30 วัน ===`,
        ...(s30Res.data
          ? [
              `ยอดขายรวม 30 วัน (หลังหักส่วนลด): ${s30Res.data.net.toLocaleString()} LAK`,
              `ยอดขายเฉลี่ย/วัน: ${Math.round(s30Res.data.net / 30).toLocaleString()} LAK`,
              `กำไรขั้นต้น 30 วัน: ${profitText(s30Res.data)}`,
            ]
          : [noData('ยอดขาย 30 วัน', s30Res.error)]),
      ]

      setContext(lines.filter(l => l !== undefined).join('\n'))
      setCtxLoading(false)
    }
    void loadCtx()
  }, [])

  // Proactive morning briefing — fires once after context loads. ask is reached through a ref:
  // it is a new function every render, and re-running on it would send the briefing again
  // after "clear chat" (which resets briefingSent).
  const askRef = useRef(ask)
  useEffect(() => { askRef.current = ask })
  useEffect(() => {
    if (!ctxLoading && !briefingSent.current) {
      briefingSent.current = true
      void askRef.current('สวัสดีครับ! ช่วยสรุปสถานการณ์ Alan Cafe วันนี้แบบครบถ้วน — ยอดขาย สต็อกวิกฤต และ 3 สิ่งที่ต้องทำด่วนวันนี้')
    }
  }, [ctxLoading])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function ask(question: string) {
    if (!question.trim() || loading) return
    const history = messages.map(m => ({ role: m.role, content: m.content }))
    setMessages(m => [...m, { role: 'user', content: question, ts: Date.now() }])
    setInput('')
    setLoading(true)

    const systemInstruction = `You are "Alan" — a world-class F&B business consultant with 20 years of hands-on experience in Southeast Asian café markets. You are the embedded AI intelligence inside Alan Cafe's proprietary Cafe OS in Attapeu, Laos.

About Alan Cafe:
- Specialty coffee shop in Attapeu, Laos serving coffee, drinks, and food
- Runs a custom Cafe OS with POS, inventory, staff, CRM, and finance modules
- Customers are a mix of local Lao people and expats

Your communication style:
- Always structure responses as: 📊 สรุปข้อมูล → 💡 ข้อค้นพบสำคัญ → ✅ แผนปฏิบัติ (numbered, prioritized by urgency)
- Speak Thai by default. Switch to Lao if user writes Lao. Switch to English if user writes English.
- ALWAYS reference specific menu item names, real staff names, and actual numbers — never give generic advice
- Benchmark against F&B industry standards: food cost 20-28%, beverage margin 65-75%, labor 25-30%, net profit 10-15%
- Think proactively: identify declining trends BEFORE they become problems
- For low stock: state urgency level (🔴 Critical / 🟡 Warning) and days until stockout
- Keep responses concise but complete. Use **bold** for key numbers and bullet points for lists.

Current real-time business data:
${context}`

    try {
      const contents = [
        ...history
          .filter(m => m.role === 'user' || m.role === 'assistant')
          .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        { role: 'user', parts: [{ text: question }] },
      ]
      const res = await fetch(AI_ANALYST_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ messages: contents, context: systemInstruction }),
      })
      const json = await res.json()
      const answer = json?.text ?? JSON.stringify(json?.error ?? json)
      setMessages(m => [...m, { role: 'assistant', content: answer, ts: Date.now() }])
    } catch {
      setMessages(m => [...m, { role: 'assistant', content: 'ไม่สามารถเชื่อมต่อ Alan AI ได้ กรุณาลองใหม่', ts: Date.now() }])
    }
    setLoading(false)
  }

  function copyMsg(content: string, idx: number) {
    navigator.clipboard.writeText(content).catch(() => null)
    setCopied(idx)
    setTimeout(() => setCopied(null), 1500)
  }

  function fmtTime(ts: number) {
    return new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 180px)', gap: 14 }}>

      {/* Status + clear bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 14px', borderRadius: 9, backgroundColor: CARD, border: `1px solid ${LINE}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: ctxLoading ? WARN : OK, flexShrink: 0, boxShadow: `0 0 5px ${ctxLoading ? WARN : OK}` }} />
          <span style={{ fontSize: 12, color: 'var(--site-sec)' }}>
            {ctxLoading ? 'กำลังโหลดข้อมูลธุรกิจ...' : 'Alan AI พร้อม — ข้อมูล real-time 7 แหล่งโหลดแล้ว'}
          </span>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => { setMessages([]); briefingSent.current = false }}
            style={{ fontSize: 11, color: 'var(--site-sec)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 8px' }}
          >
            ล้างประวัติ ✕
          </button>
        )}
      </div>

      {/* Preset smart questions */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {PRESETS.map(p => (
          <button
            key={p}
            onClick={() => void ask(p)}
            disabled={loading || ctxLoading}
            style={{
              padding: '7px 13px', borderRadius: 99, border: `1px solid ${tint(MAIN, 27)}`,
              backgroundColor: tint(MAIN, 6), color: MAIN, fontSize: 12, fontWeight: 600,
              cursor: loading || ctxLoading ? 'not-allowed' : 'pointer',
              opacity: ctxLoading ? 0.5 : 1, transition: 'opacity .15s',
            }}
          >{p}</button>
        ))}
      </div>

      {/* Chat area */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16, padding: '4px 0' }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', gap: 10, flexDirection: m.role === 'user' ? 'row-reverse' : 'row', alignItems: 'flex-start' }}>
            {/* Avatar */}
            <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, backgroundColor: m.role === 'user' ? tint(MAIN, 13) : 'var(--site-card)', border: `1px solid ${m.role === 'user' ? tint(MAIN, 40) : LINE}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
              {m.role === 'user' ? '👤' : '🤖'}
            </div>
            {/* Bubble column */}
            <div style={{ maxWidth: '78%' }}>
              {/* Name + timestamp */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexDirection: m.role === 'user' ? 'row-reverse' : 'row' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: m.role === 'user' ? MAIN : 'var(--site-sec)' }}>
                  {m.role === 'user' ? 'คุณ' : 'Alan AI'}
                </span>
                <span style={{ fontSize: 10, color: 'var(--site-sec)' }}>{fmtTime(m.ts)}</span>
              </div>
              {/* Bubble */}
              <div style={{ padding: '11px 15px', borderRadius: m.role === 'user' ? '14px 4px 14px 14px' : '4px 14px 14px 14px', backgroundColor: m.role === 'user' ? tint(MAIN, 8) : CARD, border: `1px solid ${m.role === 'user' ? tint(MAIN, 20) : LINE}`, fontSize: 13, lineHeight: 1.8, color: m.role === 'user' ? MAIN : 'var(--site-text)' }}>
                {m.role === 'assistant' ? renderMdContent(m.content) : m.content}
              </div>
              {/* Copy button — assistant only */}
              {m.role === 'assistant' && (
                <button
                  onClick={() => copyMsg(m.content, i)}
                  style={{ marginTop: 4, fontSize: 10, color: 'var(--site-sec)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 4px' }}
                >
                  {copied === i ? '✓ คัดลอกแล้ว' : '📋 คัดลอก'}
                </button>
              )}
            </div>
          </div>
        ))}

        {/* Typing indicator */}
        {loading && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ width: 30, height: 30, borderRadius: '50%', backgroundColor: 'var(--site-card)', border: `1px solid ${LINE}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>🤖</div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--site-sec)', marginBottom: 4 }}>Alan AI</div>
              <div style={{ padding: '12px 16px', borderRadius: '4px 14px 14px 14px', backgroundColor: CARD, border: `1px solid ${LINE}`, display: 'flex', gap: 6, alignItems: 'center' }}>
                {[0, 1, 2].map(j => (
                  <div key={j} style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: MAIN, animation: `pulse 1.2s ease-in-out ${j * 0.2}s infinite` }} />
                ))}
                <span style={{ fontSize: 11, color: 'var(--site-sec)', marginLeft: 4 }}>Alan กำลังคิด...</span>
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input row */}
      <div style={{ display: 'flex', gap: 10 }}>
        <input data-filter aria-label="คำถามถึง Alan"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(input) } }}
          placeholder={ctxLoading ? 'กำลังโหลดข้อมูลธุรกิจ...' : 'ถาม Alan เกี่ยวกับธุรกิจร้านคุณ...'}
          disabled={loading || ctxLoading}
          style={{ flex: 1, padding: '12px 16px', borderRadius: 10, border: `1px solid ${CTL}`, backgroundColor: CARD, color: 'var(--site-text)', fontSize: 14 }}
        />
        <button
          onClick={() => void ask(input)}
          disabled={loading || !input.trim() || ctxLoading}
          style={{ padding: '12px 22px', borderRadius: 10, border: 'none', backgroundColor: MAIN, color: '#fff', fontWeight: 700, fontSize: 14, cursor: loading || !input.trim() || ctxLoading ? 'not-allowed' : 'pointer', opacity: loading || !input.trim() || ctxLoading ? 0.6 : 1 }}
        >
          ถาม
        </button>
      </div>
    </div>
  )
}

export default function AITab() {
  type SubTab = 'alerts' | 'quests' | 'insights' | 'chat' | 'log' | 'settings'
  const [subTab, setSubTab] = useState<SubTab>('alerts')
  const SUB_TABS = [
    { key: 'alerts'   as const, label: '🚨 แจ้งเตือน' },
    { key: 'quests'   as const, label: '🎯 เควส' },
    { key: 'insights' as const, label: '📋 Insights' },
    { key: 'chat'     as const, label: '💬 ถาม Alan' },
    { key: 'log'      as const, label: '📊 Action Log' },
    { key: 'settings' as const, label: '⚙️ ตั้งค่า' },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {SUB_TABS.map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key)}
            style={{ padding: '8px 16px', borderRadius: 9, border: `1px solid ${subTab === t.key ? MAIN : LINE}`, backgroundColor: subTab === t.key ? tint(MAIN, 9) : 'transparent', color: subTab === t.key ? MAIN : 'var(--site-sec)', fontWeight: subTab === t.key ? 700 : 400, fontSize: 13, cursor: 'pointer' }}>
            {t.label}
          </button>
        ))}
      </div>
      {subTab === 'alerts'   && <AlertsSection />}
      {subTab === 'quests'   && <QuestsSection />}
      {subTab === 'insights' && <InsightsSection />}
      {subTab === 'chat'     && <ChatSection />}
      {subTab === 'log'      && <ActionLogSection />}
      {subTab === 'settings' && <AISettingsSection />}
    </div>
  )
}
