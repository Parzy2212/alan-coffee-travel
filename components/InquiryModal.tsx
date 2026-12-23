'use client'
import { useEffect, useRef, useState } from 'react'
import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import InquiryForm from '@/components/site/InquiryForm'
import s from '@/components/site/inquiry.module.css'

// Stays on the page while closed, so what was typed is still there when it opens again.
export default function InquiryModal({ open, title, guideId, experienceId, onClose, lang }: {
  open: boolean; title: string; guideId?: string; experienceId?: string; onClose: () => void; lang: Lang
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const saved = useRef(false)
  const [round, setRound] = useState(0)
  useEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal() }, [open])

  function closed() {
    if (saved.current) setRound(n => n + 1) // sent: the next time starts empty
    saved.current = false
    onClose()
  }

  return (
    <dialog ref={dialog} className={`site ${s.dialog}`} aria-labelledby="inquiry-title" onClose={closed}>
      <div className={s.top}>
        <h2 id="inquiry-title">{title}</h2>
        <button type="button" className={s.close} onClick={() => dialog.current?.close()}>{tr('inq_close', lang)}</button>
      </div>
      <p className={s.note}>{tr('inq_note', lang)}</p>
      <InquiryForm key={round} kind="web" about={title} guideId={guideId} experienceId={experienceId} onSaved={() => { saved.current = true }} lang={lang} />
    </dialog>
  )
}
