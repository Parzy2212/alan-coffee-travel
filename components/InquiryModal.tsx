'use client'
import { useEffect, useRef } from 'react'
import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import InquiryForm from '@/components/site/InquiryForm'
import s from '@/components/site/inquiry.module.css'

export default function InquiryModal({ title, guideId, experienceId, onClose, lang }: {
  title: string; guideId?: string; experienceId?: string; onClose: () => void; lang: Lang
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className={`site ${s.dialog}`} aria-labelledby="inquiry-title" onClose={onClose}>
      <div className={s.top}>
        <h2 id="inquiry-title">{title}</h2>
        <button type="button" className={s.close} onClick={() => dialog.current?.close()}>{tr('inq_close', lang)}</button>
      </div>
      <p className={s.note}>{tr('inq_note', lang)}</p>
      <InquiryForm kind="web" about={title} guideId={guideId} experienceId={experienceId} lang={lang} />
    </dialog>
  )
}
