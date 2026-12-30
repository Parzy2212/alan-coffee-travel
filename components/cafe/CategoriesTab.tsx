'use client'

import { useCallback, useEffect, useState } from 'react'
import { Field, ICON_OPTIONS, LoadError, LoadingSpinner, Toast, btnStyle, btnStyleSm, emptyEditCat, inputStyle, switchButton, type CatEdit, type CatNode, type Notice } from '@/components/cafe/shared'
import { BAD, CARD, CTL, LINE, MAIN, RAISED, tint } from '@/lib/site-colors'
import { authClient, dbErrorText } from '@/lib/supabase-auth'

// (extracted — AllergenToggle, RecipeFullForm, RecipeCard, MenuTab)

// ─── Categories Tab ───────────────────────────────────────────────────────────

function CatForm({ data, onChange, allCats, onSave, onCancel, saving, title, excludeId }: {
  data: CatEdit; onChange: (d: CatEdit) => void; allCats: CatNode[]
  onSave: () => void; onCancel: () => void; saving: boolean; title: string; excludeId?: string
}) {
  const set = (k: keyof CatEdit) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ ...data, [k]: e.target.value })

  const parentOptions = allCats.filter(c => c.id !== excludeId && !c.parent_id)

  return (
    <div style={{ padding: 18, backgroundColor: 'var(--site-bg)', border: `1px solid ${tint(MAIN, 20)}`, borderRadius: 10, marginTop: 8 }}>
      <div style={{ fontSize: 11, color: MAIN, marginBottom: 14 }}>{title}</div>

      {/* Names */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
        <Field label="ชื่อ EN *"><input value={data.name} onChange={set('name')} style={inputStyle} placeholder="Coffee" /></Field>
        <Field label="ชื่อ TH"><input value={data.name_th} onChange={set('name_th')} style={inputStyle} placeholder="กาแฟ" /></Field>
        <Field label="ชื่อ LO"><input value={data.name_lo} onChange={set('name_lo')} style={inputStyle} placeholder="ກາເຟ" /></Field>
      </div>

      {/* Icon picker */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 6,  }}>Icon</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {ICON_OPTIONS.map(ic => (
            <button key={ic} type="button" onClick={() => onChange({ ...data, icon: ic })} style={{
              width: 34, height: 34, borderRadius: 6, border: `1px solid ${data.icon === ic ? MAIN : 'var(--site-line)'}`,
              backgroundColor: data.icon === ic ? tint(MAIN, 13) : 'transparent',
              fontSize: 18, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>{ic}</button>
          ))}
          <button type="button" onClick={() => onChange({ ...data, icon: '' })} style={{
            width: 34, height: 34, borderRadius: 6, border: `1px solid ${!data.icon ? MAIN : 'var(--site-line)'}`,
            backgroundColor: !data.icon ? tint(MAIN, 13) : 'transparent',
            fontSize: 11, color: 'var(--site-sec)', cursor: 'pointer',
          }}>ไม่มี</button>
        </div>
        {data.icon && <span style={{ fontSize: 22 }}>{data.icon}</span>}
      </div>

      {/* Color + Sort + Parent */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 14 }}>
        <Field label="สี Badge">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input aria-label="เลือกสี Badge" type="color" value={data.color || '#c9a84c'} onChange={set('color')} style={{ width: 36, height: 32, padding: 2, border: `1px solid ${CTL}`, borderRadius: 4, backgroundColor: 'var(--site-card)', cursor: 'pointer' }} />
            <input aria-label="รหัสสี Badge" value={data.color} onChange={set('color')} style={{ ...inputStyle, flex: 1, fontFamily: 'monospace', fontSize: 11 }} placeholder="#c9a84c" />
          </div>
        </Field>
        <Field label="ลำดับ (sort)">
          <input value={data.sort_order} onChange={set('sort_order')} type="number" min="0" style={inputStyle} />
        </Field>
        <Field label="หมวดแม่ (Parent)">
          <select value={data.parent_id} onChange={set('parent_id')} style={{ ...inputStyle, cursor: 'pointer' }}>
            <option value="">— ไม่มี (Root) —</option>
            {parentOptions.map(c => <option key={c.id} value={c.id}>{c.icon ? c.icon + ' ' : ''}{c.name}{c.name_th ? ` (${c.name_th})` : ''}</option>)}
          </select>
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={onSave} disabled={saving} style={btnStyle(MAIN)}>{saving ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        <button onClick={onCancel} style={btnStyle('var(--site-raised)')}>ยกเลิก</button>
      </div>
    </div>
  )
}

function CatRow({ node, siblings, allFlat, depth, onReload, showMsg }: {
  node: CatNode; siblings: CatNode[]; allFlat: CatNode[]
  depth: number; onReload: () => void; showMsg: (text: string, ok?: boolean) => void
}) {
  const [editing,    setEditing]    = useState(false)
  const [addingChild, setAddingChild] = useState(false)
  const [editData,   setEditData]   = useState<CatEdit>({
    name: node.name, name_th: node.name_th ?? '', name_lo: node.name_lo ?? '',
    icon: node.icon ?? '', color: node.color ?? '#c9a84c',
    parent_id: node.parent_id ?? '', sort_order: String(node.sort_order),
  })
  const [newChildData, setNewChildData] = useState<CatEdit>(emptyEditCat())
  const [saving, setSaving] = useState(false)

  const myIdx = siblings.findIndex(s => s.id === node.id)
  const prevSibling = myIdx > 0 ? siblings[myIdx - 1] : null
  const nextSibling = myIdx < siblings.length - 1 ? siblings[myIdx + 1] : null

  const indent = depth * 24

  async function toggleActive(e: React.MouseEvent) {
    e.stopPropagation()
    const { error } = await authClient.rpc('update_category', { p_id: node.id, p_is_active: !node.is_active })
    if (error) { showMsg('บันทึกไม่สำเร็จ: ' + dbErrorText(error)); return }
    onReload()
  }

  async function saveEdit() {
    if (!editData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('update_category', {
      p_id:         node.id,
      p_name:       editData.name,
      p_name_th:    editData.name_th,
      p_name_lo:    editData.name_lo,
      p_icon:       editData.icon,
      p_color:      editData.color,
      p_sort_order: parseInt(editData.sort_order) || 0,
      p_is_active:  node.is_active,
    })
    if (!error) { showMsg('บันทึกสำเร็จ', true); setEditing(false); onReload() }
    else showMsg('บันทึกไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  async function addChild() {
    if (!newChildData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('create_category', {
      p_name:       newChildData.name,
      p_name_th:    newChildData.name_th,
      p_name_lo:    newChildData.name_lo,
      p_icon:       newChildData.icon,
      p_color:      newChildData.color,
      p_parent_id:  node.id,
      p_sort_order: parseInt(newChildData.sort_order) || 0,
    })
    if (!error) { showMsg('เพิ่มหมวดย่อยสำเร็จ', true); setAddingChild(false); setNewChildData(emptyEditCat()); onReload() }
    else showMsg('เพิ่มหมวดย่อยไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  async function deleteCat() {
    if (!confirm(`ลบหมวด "${node.name}"?`)) return
    const { data, error } = await authClient.rpc('delete_category', { p_id: node.id })
    if (data?.ok) { showMsg('ลบสำเร็จ', true); onReload() }
    else showMsg(error ? 'ลบไม่สำเร็จ: ' + dbErrorText(error) : data?.reason ?? 'ลบไม่ได้')
  }

  async function swapSort(other: CatNode) {
    const { error } = await authClient.rpc('swap_category_sort', { p_id_a: node.id, p_id_b: other.id })
    if (error) { showMsg('ย้ายลำดับไม่สำเร็จ: ' + dbErrorText(error)); return }
    onReload()
  }

  const badgeColor = node.color ?? MAIN
  const canDelete = node.menu_count === 0 && (!node.children || node.children.length === 0)

  return (
    <div>
      {/* Row */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        paddingLeft: 12 + indent, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
        backgroundColor: editing ? 'var(--site-card)' : depth === 0 ? CARD : RAISED,
        border: `1px solid ${editing ? tint(MAIN, 27) : LINE}`,
        borderRadius: 8, opacity: node.is_active ? 1 : 0.45,
        marginBottom: 4,
      }}>
        {/* Active toggle */}
        <button type="button" role="switch" aria-checked={node.is_active} aria-label={`เปิดใช้หมวด ${node.name}`} onClick={toggleActive} title={node.is_active ? 'ปิด' : 'เปิด'} style={switchButton}>
          <span style={{ display: 'block', width: 30, height: 17, borderRadius: 9, backgroundColor: node.is_active ? MAIN : CTL, transition: 'background .2s' }} />
        </button>

        {/* Icon */}
        {node.icon && <span style={{ fontSize: 18, flexShrink: 0 }}>{node.icon}</span>}

        {/* Names */}
        <div style={{ flex: '1 1 150px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--site-text)' }}>{node.name}</span>
            <span style={{
              whiteSpace: 'nowrap', fontSize: 11, padding: '1px 8px', borderRadius: 10,
              backgroundColor: tint(badgeColor, 13), color: 'var(--site-text)', border: `1px solid ${tint(badgeColor, 27)}`,
            }}>
              {node.menu_count} เมนู
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            {node.name_th && <span style={{ fontSize: 11, color: 'var(--site-sec)' }}>{node.name_th}</span>}
            {node.name_lo && <span style={{ fontSize: 11, color: 'var(--site-sec)' }}>{node.name_lo}</span>}
          </div>
        </div>

        {/* Color swatch */}
        {node.color && (
          <div style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: node.color, flexShrink: 0 }} title={node.color} />
        )}

        {/* Sort buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
          <button onClick={() => prevSibling && swapSort(prevSibling)} disabled={!prevSibling} style={{ width: 22, height: 16, border: 'none', borderRadius: 3, backgroundColor: prevSibling ? 'var(--site-raised)' : 'var(--site-raised)', cursor: prevSibling ? 'pointer' : 'default', color: prevSibling ? 'var(--site-text)' : 'var(--site-mute)', fontSize: 9, lineHeight: 1 }}>▲</button>
          <button onClick={() => nextSibling && swapSort(nextSibling)} disabled={!nextSibling} style={{ width: 22, height: 16, border: 'none', borderRadius: 3, backgroundColor: nextSibling ? 'var(--site-raised)' : 'var(--site-raised)', cursor: nextSibling ? 'pointer' : 'default', color: nextSibling ? 'var(--site-text)' : 'var(--site-mute)', fontSize: 9, lineHeight: 1 }}>▼</button>
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, marginLeft: 'auto' }}>
        <button onClick={() => { setAddingChild(!addingChild); setEditing(false) }} style={btnStyleSm(tint(MAIN, 9), MAIN)}>+ ย่อย</button>
        <button onClick={() => { setEditing(!editing); setAddingChild(false) }} style={btnStyleSm('var(--site-raised)', 'var(--site-sec)')}>แก้ไข</button>
        {canDelete && (
          <button onClick={deleteCat} style={btnStyleSm(tint(BAD, 9), BAD)}>ลบ</button>
        )}
        </div>
      </div>

      {/* Edit form */}
      {editing && (
        <div style={{ marginLeft: indent + 12, marginBottom: 8 }}>
          <CatForm
            title={`แก้ไข: ${node.name}`}
            data={editData} onChange={setEditData}
            allCats={allFlat} excludeId={node.id}
            saving={saving} onSave={saveEdit} onCancel={() => setEditing(false)}
          />
        </div>
      )}

      {/* Add child form */}
      {addingChild && (
        <div style={{ marginLeft: indent + 12, marginBottom: 8 }}>
          <CatForm
            title={`+ เพิ่มหมวดย่อยใน: ${node.name}`}
            data={{ ...newChildData, parent_id: node.id }}
            onChange={d => setNewChildData({ ...d, parent_id: node.id })}
            allCats={allFlat}
            saving={saving} onSave={addChild} onCancel={() => setAddingChild(false)}
          />
        </div>
      )}

      {/* Children */}
      {node.children && node.children.length > 0 && (
        <div style={{ marginLeft: indent + 12 }}>
          {node.children.map(child => (
            <CatRow
              key={child.id} node={child} siblings={node.children!}
              allFlat={allFlat} depth={depth + 1} onReload={onReload} showMsg={showMsg}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default function CategoriesTab() {
  const [cats,     setCats]     = useState<CatNode[]>([])
  const [allFlat,  setAllFlat]  = useState<CatNode[]>([])
  const [loading,  setLoading]  = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [newData,  setNewData]  = useState<CatEdit>(emptyEditCat())
  const [saving,   setSaving]   = useState(false)
  const [msg,      setMsg]      = useState<Notice | null>(null)

  const [loadErr,  setLoadErr]  = useState('')

  const showMsg = (text: string, ok = false) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500) }

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await authClient.rpc('get_categories_tree')
    setLoadErr(error ? dbErrorText(error) : '')
    if (error) { setLoading(false); return }
    const flat = (data as CatNode[]) ?? []
    setAllFlat(flat)

    // Build tree
    const map = new Map<string, CatNode>()
    flat.forEach(c => map.set(c.id, { ...c, children: [] }))
    const roots: CatNode[] = []
    map.forEach(node => {
      if (node.parent_id && map.has(node.parent_id)) {
        map.get(node.parent_id)!.children!.push(node)
      } else {
        roots.push(node)
      }
    })
    // Sort each level by sort_order
    const sortNodes = (nodes: CatNode[]) => {
      nodes.sort((a, b) => a.sort_order - b.sort_order)
      nodes.forEach(n => n.children && sortNodes(n.children))
    }
    sortNodes(roots)
    setCats(roots)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createRoot() {
    if (!newData.name.trim()) { showMsg('กรุณาระบุชื่อหมวด'); return }
    setSaving(true)
    const { error } = await authClient.rpc('create_category', {
      p_name:       newData.name,
      p_name_th:    newData.name_th,
      p_name_lo:    newData.name_lo,
      p_icon:       newData.icon,
      p_color:      newData.color,
      p_parent_id:  newData.parent_id || null,
      p_sort_order: parseInt(newData.sort_order) || 0,
    })
    if (!error) { showMsg('เพิ่มหมวดสำเร็จ', true); setShowForm(false); setNewData(emptyEditCat()); await load() }
    else showMsg('เพิ่มหมวดไม่สำเร็จ: ' + dbErrorText(error))
    setSaving(false)
  }

  if (loading) return <LoadingSpinner />

  const totalMenus = allFlat.reduce((s, c) => s + c.menu_count, 0)

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, color: MAIN,  }}>
            หมวดหมู่ทั้งหมด{!loadErr && ` (${allFlat.length})`}
          </div>
          <div style={{ fontSize: 11, color: 'var(--site-sec)', marginTop: 3 }}>
            {!loadErr && `ครอบคลุม ${totalMenus} เมนู`}
          </div>
        </div>
        <button onClick={() => { setShowForm(!showForm); setNewData(emptyEditCat()) }} style={btnStyle(MAIN)}>
          {showForm ? '✕ ปิด' : '+ เพิ่มหมวดหมู่'}
        </button>
      </div>

      <Toast msg={msg} />

      {/* Add root form */}
      {showForm && (
        <div style={{ marginBottom: 20 }}>
          <CatForm
            title="เพิ่มหมวดหมู่ใหม่"
            data={newData} onChange={setNewData}
            allCats={allFlat}
            saving={saving} onSave={createRoot} onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {/* Tree */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {cats.map(root => (
          <CatRow
            key={root.id} node={root} siblings={cats}
            allFlat={allFlat} depth={0} onReload={load} showMsg={showMsg}
          />
        ))}
        {loadErr && <LoadError what="หมวดหมู่" error={loadErr} onRetry={() => void load()} />}
        {!loadErr && cats.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--site-sec)', padding: 48, fontSize: 14 }}>
            ยังไม่มีหมวดหมู่ — กด “+ เพิ่มหมวดหมู่” เพื่อเริ่ม
          </div>
        )}
      </div>
    </div>
  )
}
