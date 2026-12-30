'use client'

// Cash drawer, classic look. State and actions are in useCashDrawer, shared with the new look.

import { useEffect, useRef, type ReactNode } from 'react'
import { isAutoPrintOn } from '@/lib/thermal-printer'
import { say, t } from '@/lib/pos-i18n'
import { HeldAtClose, type HeldForClose } from '@/components/pos/HeldAtClose'
import { DRAWER_KEYS, IN_CATEGORIES, OUT_CATEGORIES, useCashDrawer, type Field } from '@/components/pos/terminal/useCashDrawer'
import { DEPOSIT_CATEGORY, splitPaidOut, METHOD_LABEL, cashBeforeOpen, dateTime, fmt, sign, time } from '@/lib/print/shift-summary'

const GOLD  = '#c9a84c'
const BLACK = '#0f0f0f'
const GREEN = '#4cba7f'
const RED   = '#e05555'
const BLUE  = '#6aa9ff'
const ORANGE = '#f59e0b'
const MUTED = 'rgba(255,255,255,0.45)'
const PANEL = '#1a1a1a'
const LINE  = 'rgba(255,255,255,0.08)'

export function CashDrawer({ shopId, held, onClose }: { shopId: string | null; held: HeldForClose; onClose: () => void }) {
  const {
    st, load, loadErr, view, amount, pin, mgrPin, reason, setReason, note, setNote, category, setCategory, pinField, amountStep, editAmount, kind, setKind,
    cancelId, setCancelId, field, setField, busy, err, openNote, summary, printMsg, counterPin, resetInputs, press, openDrawer, saveMovement,
    cancelMovement, countCash, recount, closeDrawer, printSummary,
    session, carried, differs, result, sales, moves,
  } = useCashDrawer(shopId)
  const overlayRef = useRef<HTMLDivElement>(null)
  // Escape, which Back sends too, does what the close button does
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [busy, onClose])

  // ── small building blocks ──────────────────────────────────────────────
  const label = (text: string) => <div style={{ fontSize: 11, color: MUTED, marginBottom: 5 }}>{text}</div>
  const box = (f: Field, value: string, placeholder: string, masked = false) => (
    <div onClick={() => setField(f)} role="button" aria-label={placeholder}
      style={{ padding: '10px 12px', borderRadius: 8, border: `2px solid ${field === f ? GOLD : 'rgba(255,255,255,0.12)'}`, backgroundColor: field === f ? `${GOLD}0d` : PANEL, cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: masked ? 'center' : 'flex-end', letterSpacing: masked ? 8 : 0 }}>
      <span style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: value ? '#fff' : 'rgba(255,255,255,0.25)' }}>
        {value ? (masked ? '•'.repeat(value.length) : fmt(Number(value))) : placeholder}
      </span>
    </div>
  )
  const numpad = (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
      {DRAWER_KEYS.map(k => (
        <button key={k} onClick={() => press(k)} style={{ padding: '12px 0', borderRadius: 8, border: 'none', backgroundColor: k === '⌫' ? 'rgba(220,80,80,0.14)' : 'rgba(255,255,255,0.07)', color: k === '⌫' ? '#e07070' : '#fff', fontSize: 18, fontWeight: 700, cursor: 'pointer' }}>{k}</button>
      ))}
    </div>
  )
  // the box being typed in stays next to the keys; on a wide screen the rest is beside them
  const entry = (rest: ReactNode, typed: ReactNode, keysFirst = false) => (
    <div style={{ display: 'flex', flexWrap: keysFirst ? 'wrap-reverse' : 'wrap', gap: 16, alignItems: keysFirst ? 'flex-end' : 'flex-start' }}>
      <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>{rest}</div>
      <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>{typed}{numpad}</div>
    </div>
  )
  // on the PIN step: the amount as it will be saved
  const entered = (text: string) => card(<>
    <div style={{ fontSize: 12, color: MUTED }}>{text}</div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <b style={{ flex: 1, minWidth: 0, fontSize: 24, color: GOLD, overflowWrap: 'anywhere' }}>{fmt(Number(amount))} ₭</b>
      <button onClick={editAmount} disabled={busy} style={{ minHeight: 44, padding: '0 14px', borderRadius: 8, border: `1px solid ${LINE}`, background: 'none', color: '#fff', fontSize: 14, cursor: 'pointer' }}>{t('editAmount', 'th')}</button>
    </div>
  </>)
  const save = (text: string, onClick: () => void) => primary(amountStep ? t('nextPin', 'th') : `${text} ${fmt(Number(amount))}`, onClick)
  const textInput = (value: string, set: (v: string) => void, placeholder: string) => (
    <input value={value} onChange={e => set(e.target.value)} placeholder={placeholder} maxLength={200}
      style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.14)', backgroundColor: PANEL, color: '#fff', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
  )
  const primary = (text: string, onClick: () => void, disabled = false) => (
    <button onClick={onClick} disabled={busy || disabled}
      style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', backgroundColor: GOLD, color: BLACK, fontWeight: 800, fontSize: 15, cursor: busy ? 'wait' : 'pointer', opacity: busy || disabled ? 0.55 : 1 }}>
      {busy ? 'กำลังบันทึก...' : text}
    </button>
  )
  const secondary = (text: string, onClick: () => void, color = 'rgba(255,255,255,0.75)') => (
    <button onClick={onClick} disabled={busy}
      style={{ width: '100%', padding: 12, borderRadius: 10, border: `1px solid ${LINE}`, backgroundColor: 'rgba(255,255,255,0.04)', color, fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: busy ? 0.55 : 1 }}>
      {text}
    </button>
  )
  const line = (l: string, r: string, color = '#fff', bold = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: bold ? 15 : 13, fontWeight: bold ? 800 : 500, padding: '3px 0' }}>
      <span style={{ color: bold ? '#fff' : 'rgba(255,255,255,0.7)' }}>{l}</span>
      <span style={{ color, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{r}</span>
    </div>
  )
  const card = (children: React.ReactNode, accent?: string) => (
    <div style={{ padding: '12px 14px', borderRadius: 10, backgroundColor: PANEL, border: `1px solid ${accent ?? LINE}` }}>{children}</div>
  )
  const errBox = err && <div role="alert" style={{ color: RED, fontSize: 13, padding: '8px 10px', borderRadius: 8, backgroundColor: `${RED}14` }}>{say(err, 'th')}</div>

  // ── views ──────────────────────────────────────────────────────────────
  let title = 'เงินสดในลิ้นชัก'
  let body: React.ReactNode

  if (summary) {
    const d = summary.difference
    title = 'ปิดกะแล้ว'
    body = (
      <>
        {card(<>
          {line('เงินสดที่ควรมี', `${fmt(summary.expected)} ₭`)}
          {line('นับได้', `${fmt(summary.counted)} ₭`)}
          {line(d < 0 ? 'ขาด' : d > 0 ? 'เกิน' : 'ยอดตรง', `${sign(d)} ₭`, d === 0 ? GREEN : RED, true)}
          <div style={{ fontSize: 12, color: MUTED, marginTop: 6 }}>
            {summary.no_checker ? 'ไม่มีผู้ตรวจ (แจ้งเจ้าของร้านแล้ว)' : `ผู้ตรวจ: ${summary.checked_by}`} · ยอดที่นับได้ยกไปเป็นเงินเปิดกะถัดไป
          </div>
        </>, d === 0 ? `${GREEN}55` : `${RED}55`)}
        {printMsg && <div style={{ fontSize: 13, color: 'key' in printMsg && printMsg.key === 'summaryFailed' ? RED : MUTED }}>{say(printMsg, 'th')}</div>}
        {secondary(printMsg && 'key' in printMsg && printMsg.key === 'autoPrintOff' ? '🖨 พิมพ์ใบสรุป' : 'พิมพ์ใบสรุปอีกครั้ง', () => void printSummary(summary))}
        {primary('เสร็จ', onClose)}
      </>
    )
  } else if (loadErr) {
    body = <>{<div style={{ color: RED, fontSize: 14 }}>{say(loadErr, 'th')}</div>}{primary('ลองใหม่', () => void load())}</>
  } else if (!st) {
    body = <div style={{ color: MUTED, fontSize: 14, padding: '30px 0', textAlign: 'center' }}>กำลังโหลด...</div>
  } else if (!session) {
    title = 'เปิดกะ: เงินเปิดลิ้นชัก'
    body = (
      <>
        {amountStep ? entry(<>
        {carried !== null ? card(<>
          <div style={{ fontSize: 11, color: MUTED }}>ยกยอดจากกะก่อน</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: GOLD, marginTop: 2 }}>{fmt(carried)} ₭</div>
          {st.carried_from && <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{st.carried_from.counted_by ?? '-'} นับได้ตอนปิดกะ {dateTime(st.carried_from.counted_at)}</div>}
          {!!st.cash_since_count && <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>รวมเงินสดที่ขายหลังนับแล้ว {sign(st.cash_since_count)}</div>}
        </>) : card(<div style={{ fontSize: 13, color: MUTED }}>กะแรกของร้าน: นับเงินในลิ้นชักตอนนี้แล้วใส่ยอด</div>)}
        {differs && (
          <div>
            <div style={{ fontSize: 12, color: RED, marginBottom: 5 }}>ไม่ตรงกับยอดยกมา {sign(Number(amount) - Math.round(carried ?? 0))} ₭ ต้องใส่เหตุผล</div>
            {textInput(reason, setReason, 'เช่น เจ้าของร้านเอาไปฝากธนาคาร')}
          </div>
        )}
        </>, <div>{label(carried !== null ? 'เงินในลิ้นชักตอนนี้ (แก้ได้ถ้าไม่ตรง)' : 'เงินในลิ้นชักตอนนี้')}{box('amount', amount, '0')}</div>)
          : entry(entered('เงินในลิ้นชักตอนนี้'), <div>{label('PIN ของคุณ')}{box('pin', pin, 'PIN', true)}</div>)}
        {openNote && <div role="status" style={{ color: ORANGE, fontSize: 13, padding: '8px 10px', borderRadius: 8, backgroundColor: `${ORANGE}14` }}>{say(openNote, 'th')}</div>}
        {errBox}
        {save('เริ่มกะ', () => void openDrawer())}
      </>
    )
  } else if (view === 'move') {
    title = kind === 'paid_out' ? 'จ่ายเงินออกจากลิ้นชัก' : 'ใส่เงินเข้าลิ้นชัก'
    const cats = kind === 'paid_out' ? OUT_CATEGORIES : IN_CATEGORIES
    body = (
      <>
        {amountStep ? entry(<>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['paid_out', 'paid_in'] as const).map(k => (
            <button key={k} onClick={() => { setKind(k); setCategory('') }}
              style={{ flex: 1, padding: '8px 0', borderRadius: 8, fontSize: 13, fontWeight: kind === k ? 800 : 500, cursor: 'pointer', border: `1px solid ${kind === k ? GOLD : LINE}`, backgroundColor: kind === k ? `${GOLD}18` : 'transparent', color: kind === k ? GOLD : MUTED }}>
              {k === 'paid_out' ? 'จ่ายออก' : 'ใส่เงินเข้า'}
            </button>
          ))}
        </div>
        <div>
          {label(kind === 'paid_out' ? 'จ่ายค่าอะไร (ต้องเลือก)' : 'ใส่เงินเพราะอะไร (ต้องเลือก)')}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {cats.map(cName => (
              <button key={cName} onClick={() => setCategory(cName)}
                style={{ padding: '8px 12px', borderRadius: 999, fontSize: 13, cursor: 'pointer', border: `1px solid ${category === cName ? GOLD : 'rgba(255,255,255,0.14)'}`, backgroundColor: category === cName ? `${GOLD}22` : 'transparent', color: category === cName ? GOLD : '#fff', fontWeight: category === cName ? 700 : 400 }}>
                {cName}
              </button>
            ))}
          </div>
        </div>
        {textInput(note, setNote, category === 'อื่นๆ' ? 'รายละเอียด (ต้องใส่)' : 'รายละเอียด เช่น น้ำแข็ง 3 ถุง ร้านป้าแดง')}
        </>, <div>{label('จำนวนเงิน')}{box('amount', amount, '0')}</div>, true)
          : entry(entered(`${category}${note.trim() ? ` · ${note.trim()}` : ''}`), pinField === 'mgr'
            ? <div>{label('PIN ผู้จัดการ')}{box('mgr', mgrPin, 'PIN', true)}</div>
            : <div>{label(kind === 'paid_out' ? 'PIN ของคนที่จ่าย' : 'PIN ของคนที่ใส่เงิน')}{box('pin', pin, 'PIN', true)}</div>)}
        {errBox}
        {save(kind === 'paid_out' ? 'บันทึกจ่ายออก' : 'บันทึกใส่เงินเข้า', () => void saveMovement())}
        {secondary('ย้อนกลับ', () => resetInputs('main'))}
        <div style={{ fontSize: 11, color: MUTED }}>บันทึกทันที ลบเองไม่ได้ ถ้าผิดต้องใช้ PIN ผู้จัดการยกเลิก</div>
      </>
    )
  } else if (view === 'cancel') {
    const m = moves.find(x => x.id === cancelId)
    title = 'ยกเลิกรายการ (PIN ผู้จัดการ)'
    body = (
      <>
        {m && card(line(`${time(m.at)} ${m.category}${m.note ? ' · ' + m.note : ''}`, `${m.kind === 'paid_out' ? '−' : '+'}${fmt(m.amount)}`))}
        {textInput(reason, setReason, 'เหตุผลที่ยกเลิก (ต้องใส่)')}
        <div>{label('PIN ผู้จัดการ')}{box('mgr', mgrPin, 'PIN', true)}</div>
        {numpad}
        {errBox}
        {primary('ยกเลิกรายการนี้', () => void cancelMovement())}
        {secondary('ย้อนกลับ', () => resetInputs('main'))}
      </>
    )
  } else if (view === 'count') {
    title = 'นับเงินสด (ไม่เห็นยอดก่อน)'
    body = (
      <>
        {entry(<>
        <HeldAtClose key="count" {...held} busy={busy} />
        {amountStep ? <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)' }}>นับเงินในลิ้นชักให้ครบ แล้วใส่ยอดที่นับได้</div> : entered('ยอดที่นับได้')}
        {card(<>
          <div style={{ fontSize: 12, color: MUTED }}>เงินสดที่ควรมี</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', marginTop: 2 }}>ซ่อนไว้ จะแสดงหลังกด &quot;ยืนยันยอดที่นับ&quot;</div>
        </>)}
        </>, amountStep
          ? <div>{label('ยอดที่นับได้')}{box('amount', amount, '0')}</div>
          : <div>{label('PIN ของคนนับ')}{box('pin', pin, 'PIN', true)}</div>)}
        {errBox}
        {save('ยืนยันยอดที่นับ', () => void countCash())}
        {secondary('ย้อนกลับ', () => resetInputs('main'))}
        <div style={{ fontSize: 11, color: MUTED }}>กดแล้วแก้ยอดเองไม่ได้ ถ้านับผิดจริงต้องให้ผู้จัดการนับซ้ำ</div>
      </>
    )
  } else if (view === 'recount') {
    title = 'นับซ้ำ (PIN ผู้จัดการ)'
    body = (
      <>
        {entry(<>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)' }}>ผู้จัดการนับเงินในลิ้นชักใหม่ แล้วใส่ยอด (แจ้งเจ้าของร้านทุกครั้ง)</div>
          {!amountStep && entered('ยอดที่นับใหม่')}
        </>, amountStep
          ? <div>{label('ยอดที่นับใหม่')}{box('amount', amount, '0')}</div>
          : <div>{label('PIN ผู้จัดการ')}{box('mgr', mgrPin, 'PIN', true)}</div>)}
        {errBox}
        {save('บันทึกยอดนับใหม่', () => void recount())}
        {secondary('ย้อนกลับ', () => resetInputs('main', 'mgr'))}
      </>
    )
  } else if (session.status === 'counted' && result) {
    const d = result.difference, before = cashBeforeOpen(session.opening_cash, result)
    const { costs, costTotal, deposits, deposited } = splitPaidOut(result.paid_out, moves)
    title = 'ผลการนับ และยืนยัน 2 คน'
    body = (
      <>
        <HeldAtClose key="confirm" {...held} busy={busy} />
        {card(<>
          {line('เงินเปิดกะ', fmt(session.opening_cash))}
          {!!before && line('หักเงินสดก่อนเปิดกะ (รวมในเงินเปิดกะแล้ว)', sign(-before))}
          {line('ขายเงินสด (หักเงินทอนแล้ว)', `${result.cash_sales < 0 ? '−' : '+'}${fmt(Math.abs(result.cash_sales))}`)}
          {(sales?.refund_bills ?? 0) > 0 && <div style={{ fontSize: 11, color: MUTED }}>หักคืนเงินบิลกะก่อน {sales?.refund_bills} บิลแล้ว ({fmt(sales?.refund_cash)})</div>}
          {(sales?.test_bills ?? 0) > 0 && <div style={{ fontSize: 12, color: ORANGE, margin: '2px 0' }}>บิลทดสอบ {sales?.test_bills} บิล {fmt(sales?.test_total)} ₭ ไม่นับในเงินสดที่ควรมี ถ้ารับเงินจริงไว้ เงินจะเกิน</div>}
          {costTotal > 0 && line(`− จ่ายออก ${costs.length} รายการ`, fmt(costTotal))}
          {deposits.length > 0 && line(`− ${DEPOSIT_CATEGORY}`, fmt(deposited))}
          {result.paid_in > 0 && line(`+ ใส่เงินเข้า ${moves.filter(m => m.kind === 'paid_in').length} รายการ`, fmt(result.paid_in))}
          <div style={{ borderTop: `1px solid ${LINE}`, margin: '6px 0' }} />
          {line('เงินสดที่ควรมี', `${fmt(result.expected)} ₭`, '#fff', true)}
          {line('นับได้', `${fmt(result.counted)} ₭`, '#fff', true)}
          {line(d < 0 ? 'ขาด' : d > 0 ? 'เกิน' : 'ยอดตรง', `${sign(d)} ₭`, d === 0 ? GREEN : RED, true)}
          <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>คนนับ {session.counted_by ?? '-'} · {time(session.counted_at)}{result.recounts > 0 ? ` · นับซ้ำ ${result.recounts} ครั้ง` : ''}</div>
        </>, d === 0 ? `${GREEN}55` : `${RED}55`)}
        {d !== 0 && <div>{label('เหตุผล (ต้องใส่เมื่อขาดหรือเกิน)')}{textInput(reason, setReason, 'เช่น ลูกค้าไม่รับเงินทอน 1 บิล')}</div>}
        {!counterPin.current && <div>{label('PIN ของคุณ (คนปิดกะ)')}{box('pin', pin, 'PIN', true)}</div>}
        <div>{label('ผู้จัดการตรวจ (PIN ผู้จัดการ)')}{box('mgr', mgrPin, 'PIN', true)}</div>
        {numpad}
        <div style={{ fontSize: 11, color: MUTED }}>ระบบ PIN เดียวกับการยกเลิกบิล ใส่ผิด 5 ครั้งถูกล็อกชั่วคราว</div>
        {errBox}
        {primary(isAutoPrintOn() ? 'ยืนยันปิดกะ และพิมพ์ใบสรุป' : 'ยืนยันปิดกะ', () => void closeDrawer(false))}
        {secondary('อยู่คนเดียว: ปิดกะโดยไม่มีคนตรวจ', () => void closeDrawer(true), GOLD)}
        {secondary('ผู้จัดการนับซ้ำ', () => resetInputs('recount'))}
        <div style={{ fontSize: 11, color: MUTED }}>ไม่มีคนตรวจ = จดว่า &quot;ไม่มีผู้ตรวจ&quot; และแจ้งเจ้าของร้าน · ยอดที่นับได้ยกไปเป็นเงินเปิดกะถัดไป</div>
      </>
    )
  } else {
    const bm = sales?.by_method ?? {}
    title = 'กะเปิดอยู่'
    body = (
      <>
        <div style={{ fontSize: 12, color: MUTED }}>
          เปิดโดย {session.opened_by ?? '-'} · {dateTime(session.opened_at)} · เงินเปิดกะ {fmt(session.opening_cash)} ₭
        </div>
        {card(<>
          <div style={{ fontSize: 12, fontWeight: 700, color: GOLD, marginBottom: 4 }}>ยอดขายกะนี้</div>
          {line(`เงินสด · ${bm.cash?.bills ?? 0} บิล`, 'แสดงหลังนับเงิน', MUTED)}
          {(['transfer', 'qr', 'card', 'split'] as const).filter(k => bm[k]).map(k => (
            <div key={k}>{line(`${METHOD_LABEL[k]} · ${bm[k].bills} บิล`, k === 'split' ? '' : fmt(bm[k].amount))}</div>
          ))}
          {line(`รวมขาย · ${sales?.bills ?? 0} บิล`, 'แสดงหลังนับเงิน', MUTED)}
          {(sales?.void_bills ?? 0) > 0 && line(`ยกเลิกบิล · ${sales?.void_bills} บิล (ไม่นับในยอดขาย)`, '')}
          {(sales?.refund_bills ?? 0) > 0 && line(`คืนเงินบิลกะก่อน · ${sales?.refund_bills} บิล (หักจากลิ้นชักนี้)`, '')}
          {(sales?.test_bills ?? 0) > 0 && line(`บิลทดสอบ · ${sales?.test_bills} บิล (ไม่นับในเงินสด)`, fmt(sales?.test_total), ORANGE)}
          <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>ไม่นับบิลทดสอบ · โอนและ QR ไม่ต้องนับเงิน ใช้ยอดนี้เทียบกับแอปธนาคาร</div>
        </>)}
        {card(<>
          <div style={{ fontSize: 12, fontWeight: 700, color: GOLD, marginBottom: 4 }}>จ่ายออก / ใส่เงินเข้า กะนี้</div>
          {moves.length === 0 && <div style={{ fontSize: 13, color: MUTED }}>ยังไม่มี</div>}
          {moves.map(m => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13 }}>
              <span style={{ color: MUTED, fontVariantNumeric: 'tabular-nums' }}>{time(m.at)}</span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{m.category}{m.note ? ` · ${m.note}` : ''}{m.by ? <span style={{ color: MUTED }}> ({m.by})</span> : null}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums', color: m.kind === 'paid_out' ? RED : BLUE, whiteSpace: 'nowrap' }}>{m.kind === 'paid_out' ? '−' : '+'}{fmt(m.amount)}</span>
              <button onClick={() => { resetInputs('cancel', 'mgr'); setCancelId(m.id ?? null) }} aria-label="ยกเลิกรายการ"
                style={{ background: 'none', border: `1px solid ${LINE}`, borderRadius: 6, color: MUTED, fontSize: 12, padding: '2px 8px', cursor: 'pointer' }}>ยกเลิก</button>
            </div>
          ))}
        </>)}
        {errBox}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {secondary('จ่ายเงินออก', () => { resetInputs('move'); setKind('paid_out') })}
          {secondary('ใส่เงินเข้า', () => { resetInputs('move'); setKind('paid_in') })}
        </div>
        {primary('นับเงินปิดกะ', () => resetInputs('count'))}
      </>
    )
  }

  return (
    <div ref={overlayRef} onClick={e => { if (e.target === overlayRef.current && !busy) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-label={title}
        style={{ backgroundColor: '#111', border: `1px solid ${GOLD}44`, borderRadius: 16, width: '100%', maxWidth: session && view === 'main' ? 460 : 760, maxHeight: 'calc(100dvh - 24px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>{title}</div>
          <button onClick={onClose} disabled={busy} aria-label="ปิด" style={{ background: 'none', border: 'none', color: MUTED, fontSize: 24, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
          {body}
        </div>
      </div>
    </div>
  )
}
