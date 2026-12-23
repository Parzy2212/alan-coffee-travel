'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AdminError, errorText, type AdminList } from './api'
import s from './admin.module.css'

export function Box({ kind, title, children }: { kind: 'ok' | 'er' | 'wa'; title: string; children?: ReactNode }) {
  return (
    <div className={`${s.box} ${s[kind]}`} role={kind === 'ok' ? 'status' : 'alert'}>
      <b>{title}</b>
      {children}
    </div>
  )
}

export function ErrorBox({ title, error }: { title: string; error: unknown }) {
  return (
    <Box kind="er" title={title}>
      <p className={s.sm}>{errorText(error)}</p>
      {error instanceof AdminError && error.kind === 'login' && (
        <a className={s.link} href="/admin/login" target="_blank">เข้าสู่ระบบใหม่</a>
      )}
    </Box>
  )
}

export function ListState<T>({ list, what, empty }: { list: AdminList<T>; what: string; empty: string }) {
  if (list.state === 'failed') return (
    <>
      <ErrorBox title={`โหลด${what}ไม่ได้`} error={list.error} />
      <button type="button" className={s.bt} onClick={() => void list.reload()}>ลองอีกครั้ง</button>
    </>
  )
  if (list.rows.length) return null
  return <p className={s.empty}>{list.state === 'loading' ? 'กำลังโหลด…' : empty}</p>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className={s.field}>
      <span className={s.lb}>{label}</span>
      {children}
      {hint && <span className={s.hint}>{hint}</span>}
    </label>
  )
}

export function Fold({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <details className={s.fold}>
      <summary><span><b>{title}</b><span className={s.hint}>{summary}</span></span></summary>
      <div className={s.foldBody}>{children}</div>
    </details>
  )
}

export function Toggle({ label, hint, on, onChange, disabled }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} className={s.toggle} onClick={() => onChange(!on)}>
      <span>{label}{hint && <span className={s.hint}>{hint}</span>}</span>
      <span className={s.knob} />
    </button>
  )
}

export function Chips<T extends string>({ options, picked, onPick }: { options: { key: T; label: string }[]; picked: T[]; onPick: (key: T) => void }) {
  return (
    <div className={s.chips}>
      {options.map(o => (
        <button key={o.key} type="button" aria-pressed={picked.includes(o.key)} className={s.chip} onClick={() => onPick(o.key)}>{o.label}</button>
      ))}
    </div>
  )
}

// `locked`: something is being changed; the sheet stays so that a failure is seen.
export function Sheet({ title, onClose, locked = false, children }: { title: string; onClose: () => void; locked?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={s.sheet} aria-label={title} onClose={() => { if (locked) ref.current?.showModal(); else onClose() }} onClick={e => { if (e.target === e.currentTarget && !locked) onClose() }}>
      <div className={s.sheetBody}>
        <b className={s.sheetTitle}>{title}</b>
        {children}
      </div>
    </dialog>
  )
}

// One change at a time: buttons are off while it is being saved, and a failure is shown, never swallowed.
export function useChange() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function run(change: () => Promise<void>): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setError(null)
    try {
      await change()
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

// The phone's back button closes the form instead of leaving /admin, and asks first when something is not saved.
// While a change is on its way (`busy`) the form stays.
export function useBackCloses(dirty: boolean, busy: boolean, onClose: () => void) {
  const [asking, setAsking] = useState(false)
  const now = useRef({ dirty, busy, onClose })
  useEffect(() => { now.current = { dirty, busy, onClose } })
  const leaving = useRef(false)
  useEffect(() => {
    const open = () => window.history.pushState({ adminForm: true }, '')
    if (!window.history.state?.adminForm) open()
    const onPop = () => {
      if (leaving.current || !(now.current.dirty || now.current.busy)) now.current.onClose()
      else { open(); if (!now.current.busy) setAsking(true) }
    }
    const onUnload = (e: BeforeUnloadEvent) => { if (now.current.dirty || now.current.busy) e.preventDefault() }
    window.addEventListener('popstate', onPop)
    window.addEventListener('beforeunload', onUnload)
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('beforeunload', onUnload) }
  }, [])
  const leave = () => { leaving.current = true; window.history.back() }
  return {
    leave,
    cancel: () => { if (dirty) setAsking(true); else leave() },
    question: asking && (
      <Sheet title="ยังไม่ได้บันทึก จะทิ้งสิ่งที่แก้ไว้ไหม" onClose={() => setAsking(false)}>
        <button type="button" className={`${s.bt} ${s.pr}`} onClick={() => setAsking(false)}>แก้ต่อ</button>
        <button type="button" className={`${s.bt} ${s.dg}`} onClick={leave}>ทิ้งที่แก้ไว้</button>
      </Sheet>
    ),
  }
}

export function FormFrame({ title, name, list, onCancel, onSave, saving, blocked, error, children }: {
  title: string; name?: string; list: string; onCancel: () => void; onSave: () => void; saving: boolean; blocked: string | null; error: unknown; children: ReactNode
}) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { if (error) end.current?.scrollIntoView({ block: 'center' }) }, [error])
  return (
    <form className={s.form} noValidate onSubmit={e => { e.preventDefault(); if (!saving && !blocked) onSave() }}>
      <div className={s.formTop}>
        <button type="button" className={s.back} aria-label={`กลับไปหน้า${list}`} onClick={onCancel}><span className={s.backArrow} /><span className={s.onWide}>กลับไปหน้า{list}</span></button>
        <h1><span className={s.onPhone}>{title}</span><span className={s.onWide}>{name ? `แก้ไข ${name}` : title}</span></h1>
        <div className={s.save}>
          <button type="button" className={`${s.bt} ${s.big}`} disabled={saving} onClick={onCancel}>ยกเลิก</button>
          <button type="submit" className={`${s.bt} ${s.big} ${s.pr}`} disabled={saving || !!blocked}>
            {saving ? 'กำลังบันทึก…' : blocked ?? (error ? 'ลองอีกครั้ง' : 'บันทึก')}
          </button>
        </div>
      </div>
      <div className={s.formBody}>
        {/* what is typed after the save started would be lost without a word */}
        <fieldset disabled={saving} className={s.plain}>{children}</fieldset>
        <div ref={end}>{error ? <ErrorBox title="ยังไม่ได้บันทึก" error={error} /> : null}</div>
      </div>
    </form>
  )
}
