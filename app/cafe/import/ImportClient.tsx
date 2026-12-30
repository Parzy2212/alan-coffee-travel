'use client'

import css from './import.module.css'
import { useEffect, useRef, useState } from 'react'
import { BAD, CTL, MAIN, OK, tint } from '@/lib/site-colors'
import { markSaved } from '@/lib/unsaved'
import {
  parseCSVtoMenuRows, parseCSVtoInventoryRows,
  validateMenuRows, validateInventoryRows,
  bulkInsertMenuItems, bulkInsertInventory,
  type ImportRow, type InventoryRow,
} from '@/lib/bulk-import'
const LS_MENU_DRAFT = 'alan_import_menu_draft'
const LS_INV_DRAFT  = 'alan_import_inv_draft'

type Mode = 'menu' | 'inventory'

const EMPTY_MENU_ROW  = (): ImportRow     => ({ product_name: '', product_name_lo: '', price_lak: '', category: '' })
const EMPTY_INV_ROW   = (): InventoryRow  => ({ name: '', name_lo: '', unit: 'g', current_qty: '0', cost_per_unit: '0' })

// A row with anything typed in it counts, also without a name: it is asked for the name, never dropped
const menuRowUsed = (r: ImportRow)    => !!(r.product_name.trim() || r.price_lak.trim() || r.product_name_lo.trim() || r.category.trim())
const invRowUsed  = (r: InventoryRow) => !!(r.name.trim() || r.name_lo.trim()) || Number(r.current_qty) !== 0 || Number(r.cost_per_unit) !== 0

const MENU_HEADERS    = ['ชื่อเมนู (EN)', 'ราคา LAK', 'ชื่อ Lao', 'หมวดหมู่']
const INV_HEADERS     = ['ชื่อวัตถุดิบ', 'ชื่อ Lao', 'หน่วย', 'จำนวนปัจจุบัน', 'ราคา/หน่วย LAK']
// text boxes, also for amounts: a number box shows nothing at all for "25,000"
const MENU_COLS = [
  { key: 'product_name', placeholder: '' }, { key: 'price_lak', placeholder: '15000', inputMode: 'numeric' },
  { key: 'product_name_lo', placeholder: '' }, { key: 'category', placeholder: 'Coffee' },
] as const
const INV_COLS = [
  { key: 'name', placeholder: '' }, { key: 'name_lo', placeholder: '' }, { key: 'unit', placeholder: 'g' },
  { key: 'current_qty', placeholder: '1000', inputMode: 'decimal' }, { key: 'cost_per_unit', placeholder: '80', inputMode: 'decimal' },
] as const

export function ImportClient() {
  const [mode,       setMode]       = useState<Mode>('menu')
  const [menuRows,   setMenuRows]   = useState<ImportRow[]>([EMPTY_MENU_ROW(), EMPTY_MENU_ROW(), EMPTY_MENU_ROW()])
  const [invRows,    setInvRows]    = useState<InventoryRow[]>([EMPTY_INV_ROW(), EMPTY_INV_ROW(), EMPTY_INV_ROW()])
  const [csvText,    setCsvText]    = useState('')
  const [showCsv,    setShowCsv]    = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitResult, setSubmitResult] = useState<{ created: number; errors: string[] } | null>(null)
  const tableRef = useRef<HTMLDivElement>(null)

  // Restore drafts
  useEffect(() => {
    try {
      const md = localStorage.getItem(LS_MENU_DRAFT)
      if (md) setMenuRows(JSON.parse(md))
      const id = localStorage.getItem(LS_INV_DRAFT)
      if (id) setInvRows(JSON.parse(id))
    } catch {}
  }, [])

  // Persist drafts
  useEffect(() => {
    try { localStorage.setItem(LS_MENU_DRAFT, JSON.stringify(menuRows)) } catch {}
  }, [menuRows])
  useEffect(() => {
    try { localStorage.setItem(LS_INV_DRAFT, JSON.stringify(invRows)) } catch {}
  }, [invRows])

  function updateMenuRow(i: number, key: keyof ImportRow, val: string) {
    setMenuRows(prev => { const next = [...prev]; next[i] = { ...next[i], [key]: val, _error: undefined }; return next })
  }
  function updateInvRow(i: number, key: keyof InventoryRow, val: string) {
    setInvRows(prev => { const next = [...prev]; next[i] = { ...next[i], [key]: val, _error: undefined, _ask: next[i]._ask && key !== 'current_qty' && key !== 'cost_per_unit' }; return next })
  }

  function addRow() {
    if (mode === 'menu')      setMenuRows(prev => [...prev, EMPTY_MENU_ROW()])
    else                      setInvRows(prev => [...prev, EMPTY_INV_ROW()])
  }
  function removeRow(i: number) {
    if (mode === 'menu')      setMenuRows(prev => prev.filter((_, idx) => idx !== i))
    else                      setInvRows(prev => prev.filter((_, idx) => idx !== i))
  }

  function handleCsvPaste() {
    if (!csvText.trim()) return
    if (mode === 'menu') {
      const parsed = validateMenuRows(parseCSVtoMenuRows(csvText))
      // rows already typed stay
      setMenuRows(prev => { const all = [...prev.filter(menuRowUsed), ...parsed]; return all.length ? all : [EMPTY_MENU_ROW()] })
    } else {
      const parsed = validateInventoryRows(parseCSVtoInventoryRows(csvText))
      setInvRows(prev => { const all = [...prev.filter(invRowUsed), ...parsed]; return all.length ? all : [EMPTY_INV_ROW()] })
    }
    setCsvText(''); setShowCsv(false)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, colIdx: number, totalCols: number) {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault()
      const nextCol = colIdx + 1
      if (nextCol < totalCols) {
        const next = tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${rowIdx}-${nextCol}"]`)
        next?.focus()
      } else {
        const nextRow = rowIdx + 1
        if (mode === 'menu' && nextRow >= menuRows.length) setMenuRows(prev => [...prev, EMPTY_MENU_ROW()])
        if (mode === 'inventory' && nextRow >= invRows.length) setInvRows(prev => [...prev, EMPTY_INV_ROW()])
        setTimeout(() => {
          const next = tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${nextRow}-0"]`)
          next?.focus()
        }, 20)
      }
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const nextRow = rowIdx + 1
      if (mode === 'menu' && nextRow >= menuRows.length) setMenuRows(prev => [...prev, EMPTY_MENU_ROW()])
      if (mode === 'inventory' && nextRow >= invRows.length) setInvRows(prev => [...prev, EMPTY_INV_ROW()])
      setTimeout(() => {
        const next = tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${nextRow}-0"]`)
        next?.focus()
      }, 20)
    }
  }

  async function handleSubmit() {
    setSubmitting(true); setSubmitResult(null)
    try { await sendRows() }
    catch (e) { setSubmitResult({ created: 0, errors: [e instanceof Error ? e.message : String(e)] }) }
    finally { setSubmitting(false) }
  }

  async function sendRows() {
    let res: { created: number; errors: string[] }
    if (mode === 'menu') {
      const validated = validateMenuRows(menuRows.filter(menuRowUsed))
      setMenuRows(prev => prev.map(r => menuRowUsed(r) ? validateMenuRows([r])[0] : r))
      if (validated.some(r => r._error)) return
      const sent = await bulkInsertMenuItems(validated); res = sent
      // rows that did not get in stay, to be sent again
      if (sent.created > 0) setMenuRows(sent.failed.length ? sent.failed : [EMPTY_MENU_ROW()])
    } else {
      const validated = validateInventoryRows(invRows.filter(invRowUsed))
      setInvRows(prev => prev.map(r => invRowUsed(r) ? validateInventoryRows([r])[0] : r))
      if (validated.some(r => r._error)) return
      const sent = await bulkInsertInventory(validated); res = sent
      if (sent.created > 0) setInvRows(sent.failed.length ? sent.failed : [EMPTY_INV_ROW()])
    }
    if (!res.errors.length) markSaved()
    setSubmitResult(res)
  }

  const usedRows  = mode === 'menu' ? menuRows.filter(menuRowUsed) : invRows.filter(invRowUsed)
  const validRows = usedRows.filter(r => !r._error).length
  const hasErrors = (mode === 'menu' ? menuRows : invRows).some(r => r._error)
  // rows with an error first get that repaired
  const asked     = mode === 'menu' ? [] : invRows.flatMap((r, i) => r._ask && !r._error ? [{ r, n: i + 1 }] : [])
  const headers   = mode === 'menu' ? MENU_HEADERS : INV_HEADERS
  const table: { error?: string; cells: { value: string; set: (v: string) => void; placeholder: string; inputMode?: 'numeric' | 'decimal' }[] }[] = mode === 'menu'
    ? menuRows.map((row, ri) => ({ error: row._error, cells: MENU_COLS.map(c => ({ ...c, value: row[c.key], set: v => updateMenuRow(ri, c.key, v) })) }))
    : invRows.map((row, ri) => ({ error: row._error, cells: INV_COLS.map(c => ({ ...c, value: row[c.key], set: v => updateInvRow(ri, c.key, v) })) }))

  const cellStyle: React.CSSProperties = {
    border: `1px solid ${CTL}`, backgroundColor: 'transparent', color: 'var(--site-text)', fontSize: 13,
    padding: '8px 10px', width: '100%', fontFamily: 'inherit',
  }
  const thStyle: React.CSSProperties = {
    padding: '10px 10px', fontSize: 11, color: MAIN, 
    fontWeight: 700, textAlign: 'left', borderBottom: '1px solid var(--site-line)',
  }

  return (
    <div>
      <div style={{ maxWidth: 900 }}>
        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--site-text)', marginBottom: 6 }}>นำเข้าข้อมูลจำนวนมาก</div>
          <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>
            พิมพ์หรือวางจากตารางเพื่อเพิ่มเมนูหรือวัตถุดิบหลายรายการพร้อมกัน — กด Tab เพื่อย้ายช่อง, Enter ขึ้นแถวใหม่
          </div>
        </div>

        {/* Nothing can be typed while the rows are being sent: the answer replaces the table */}
        <fieldset disabled={submitting} className={css.locked}>
        {/* Mode tabs */}
        <div style={{ display: 'flex', gap: 0, marginBottom: 20, backgroundColor: 'var(--site-card)', borderRadius: 10, padding: 4, width: 'fit-content', border: '1px solid var(--site-line)' }}>
          {(['menu', 'inventory'] as const).map(m => (
            <button key={m} onClick={() => { setMode(m); setSubmitResult(null) }} style={{
              padding: '8px 20px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
              backgroundColor: mode === m ? MAIN : 'transparent',
              color: mode === m ? '#fff' : 'var(--site-sec)',
              transition: 'all 0.15s',
            }}>
              {m === 'menu' ? 'เมนู' : 'วัตถุดิบ'}
            </button>
          ))}
        </div>

        {/* CSV Paste toggle */}
        <div style={{ marginBottom: 12 }}>
          <button onClick={() => setShowCsv(!showCsv)} style={{
            padding: '6px 14px', borderRadius: 7, border: '1px solid var(--site-line)',
            backgroundColor: 'var(--site-raised)', color: 'var(--site-sec)',
            fontSize: 12, fontWeight: 600, cursor: 'pointer',
          }}>
            {showCsv ? 'ซ่อน CSV' : '📋 วาง CSV'}
          </button>
        </div>

        {showCsv && (
          <div style={{ marginBottom: 16, padding: 16, backgroundColor: 'var(--site-card)', borderRadius: 12, border: '1px solid var(--site-line)' }}>
            <div style={{ fontSize: 11, color: 'var(--site-sec)', marginBottom: 8 }}>
              {mode === 'menu'
                ? 'Format: ชื่อ, ราคา, ชื่อ Lao, หมวดหมู่'
                : 'Format: ชื่อ, ชื่อ Lao, หน่วย, จำนวน, ราคา/หน่วย'}
            </div>
            <textarea aria-label="ข้อความ CSV"
              value={csvText}
              onChange={e => setCsvText(e.target.value)}
              placeholder={mode === 'menu' ? 'Espresso, 15000, ເອສເປຣໂຊ, Coffee' : 'Coffee beans, ເມັດກາເຟ, g, 1000, 80'}
              style={{ width: '100%', height: 120, backgroundColor: 'var(--site-bg)', border: `1px solid ${CTL}`, borderRadius: 8, color: 'var(--site-text)', fontSize: 12, fontFamily: 'monospace', padding: 10, resize: 'vertical', boxSizing: 'border-box' }}
            />
            <button onClick={handleCsvPaste} style={{
              marginTop: 8, padding: '7px 16px', borderRadius: 7, border: 'none',
              backgroundColor: MAIN, color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer',
            }}>นำเข้า CSV</button>
          </div>
        )}

        {/* Spreadsheet table */}
        <div ref={tableRef} style={{ backgroundColor: 'var(--site-card)', borderRadius: 14, border: '1px solid var(--site-line)', overflowX: 'auto', marginBottom: 16 }}>
          <table className={css.table} style={{ width: '100%', minWidth: mode === 'menu' ? 540 : 640, borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th className={css.number} style={thStyle}>#</th>
                {headers.map((h, i) => (
                  <th key={i} style={{ ...thStyle, width: i === 0 ? '30%' : 'auto' }}>{h}</th>
                ))}
                <th style={{ ...thStyle, width: 56 }} />
              </tr>
            </thead>
            <tbody>
              {table.map((row, ri) => (
                <tr key={ri} style={{ borderBottom: '1px solid var(--site-line)', backgroundColor: row.error ? tint(BAD, 3) : 'transparent' }}>
                  <td className={css.number}>{ri + 1}</td>
                  {row.cells.map((cell, ci) => (
                    <td key={headers[ci]} data-label={headers[ci]} className={ci === 0 ? css.wide : undefined} style={{ padding: 0, borderRight: '1px solid var(--site-line)' }}>
                      <input aria-label={`${headers[ci]} แถว ${ri + 1}`}
                        data-cell={`${ri}-${ci}`}
                        value={cell.value}
                        onChange={e => cell.set(e.target.value)}
                        onKeyDown={e => handleKeyDown(e, ri, ci, row.cells.length)}
                        style={{ ...cellStyle, ...(row.error && { border: `1px solid ${BAD}` }) }}
                        placeholder={cell.placeholder}
                        type="text" inputMode={cell.inputMode}
                      />
                    </td>
                  ))}
                  <td className={css.action}>
                    {row.error && <span title={row.error} style={{ color: BAD, fontSize: 14, cursor: 'help' }}>⚠</span>}
                    <button aria-label={`ลบแถว ${ri + 1}`} onClick={() => removeRow(ri)} style={{ background: 'none', border: 'none', color: 'var(--site-sec)', cursor: 'pointer', fontSize: 14, padding: 4 }}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ padding: '10px 12px' }}>
            <button onClick={addRow} style={{
              padding: '6px 14px', borderRadius: 6, border: '1px dashed var(--site-line)',
              backgroundColor: 'transparent', color: 'var(--site-sec)',
              fontSize: 12, cursor: 'pointer',
            }}>+ เพิ่มแถว</button>
          </div>
        </div>

        </fieldset>

        {asked.length > 0 && (
          <div role="alert" style={{ padding: '14px 18px', borderRadius: 12, marginBottom: 20, border: `1px solid ${MAIN}`, fontSize: 13 }}>
            {asked.map(({ r, n }) => <div key={n}>แถว {n}: {r.name} จำนวน {r.current_qty} ราคา/หน่วย {r.cost_per_unit} ถูกไหม</div>)}
            <button onClick={() => setInvRows(prev => prev.map(r => r._error ? r : { ...r, _ask: false }))} style={{ marginTop: 10, minHeight: 44, padding: '7px 16px', borderRadius: 7, border: 'none', backgroundColor: MAIN, color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>ถูกแล้วทั้งหมด</button>
            <div style={{ marginTop: 6, color: 'var(--site-sec)' }}>ถ้าไม่ถูก ให้แก้ตัวเลขในแถวนั้น</div>
          </div>
        )}

        {/* Result, next to the button: at the top it is off the screen of a phone */}
        {submitResult && (
          <div role="status" style={{
            padding: '14px 18px', borderRadius: 12, marginBottom: 20,
            backgroundColor: submitResult.errors.length === 0 ? tint(OK, 6) : tint(BAD, 6),
            border: `1px solid ${tint(submitResult.errors.length === 0 ? OK : BAD, 20)}`,
          }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: submitResult.errors.length === 0 ? OK : 'var(--site-text)', marginBottom: submitResult.errors.length ? 6 : 0 }}>
              {submitResult.created > 0 ? `สร้างสำเร็จ ${submitResult.created} รายการ` : 'ไม่มีรายการที่สร้างได้'}
            </div>
            {submitResult.errors.map((e, i) => (
              <div key={i} style={{ fontSize: 12, color: BAD }}>{e}</div>
            ))}
          </div>
        )}

        {/* Submit */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--site-sec)' }}>
            {validRows > 0 ? `${validRows} รายการพร้อมนำเข้า` : 'ยังไม่มีข้อมูล'}
            {hasErrors && <div role="alert" style={{ color: BAD, marginTop: 4 }}>{(mode === 'menu' ? menuRows : invRows).map((r, i) => r._error && <div key={i}>แถว {i + 1}: {r._error}</div>)}</div>}
          </div>
          <button
            onClick={() => void handleSubmit()}
            disabled={submitting || usedRows.length === 0 || hasErrors || asked.length > 0}
            style={{
              padding: '10px 28px', borderRadius: 10, border: 'none',
              backgroundColor: validRows > 0 && !hasErrors && !asked.length ? MAIN : 'var(--site-raised)',
              color: validRows > 0 && !hasErrors && !asked.length ? '#fff' : 'var(--site-sec)',
              fontWeight: 800, fontSize: 14, cursor: submitting ? 'wait' : 'pointer',
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? 'กำลังนำเข้า...' : `นำเข้า ${validRows} รายการ`}
          </button>
        </div>
      </div>
    </div>
  )
}
