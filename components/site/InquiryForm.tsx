'use client'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { whatsappUrl } from '@/lib/contact'
import { track } from '@/lib/track'
import { inquiryNumber, newInquiryId, sendInquiry, type InquiryAnswer } from '@/lib/inquiry'
import site from './site.module.css'
import s from './inquiry.module.css'

type Problem = Exclude<InquiryAnswer, 'saved'> | 'contact' | 'empty'
const EMPTY = { name: '', phone: '', email: '', country: '', date: '', group: '', province: '', specialties: '', message: '' }

export default function InquiryForm({ kind, about, guideId, experienceId, onSaved, lang }: {
  kind: 'web' | 'guide_application'; about?: string; guideId?: string; experienceId?: string; onSaved?: () => void; lang: Lang
}) {
  const [form, setForm] = useState(EMPTY)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const id = useRef<string | null>(null)
  // the form is on the page before it is wanted (a closed window): "opened" is the first tap into it
  const opened = useRef(false)
  const alert = useRef<HTMLDivElement>(null)
  useEffect(() => { if (problem) alert.current?.scrollIntoView({ block: 'nearest' }) }, [problem])

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => {
      id.current = null // changed text is a new request: the old id may already be saved with the old text
      setForm(f => ({ ...f, [key]: e.target.value }))
    },
  })
  const applying = kind === 'guide_application'
  const message = applying
    ? [form.province && `Province: ${form.province}`, form.specialties && `Specialties: ${form.specialties}`, form.message && `Languages and other: ${form.message}`].filter(Boolean).join('\n')
    : form.message

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending) return
    if (!form.name.trim() || (!applying && !form.message.trim())) { setProblem('empty'); return }
    if (!form.phone.trim() && !form.email.trim()) { setProblem('contact'); return }
    id.current ??= newInquiryId()
    setSending(true)
    setProblem(null)
    const result = await sendInquiry({
      id: id.current, kind, name: form.name, phone: form.phone, email: form.email, message,
      country: form.country, date: form.date, group: form.group ? Number(form.group) : null, guideId, experienceId,
    })
    setSending(false)
    if (result !== 'saved') { setProblem(result); return }
    setSaved(id.current)
    track('form', { l: 'sent' })
    onSaved?.()
  }

  if (saved) {
    return (
      <div className={s.done} role="status">
        <h2>{tr('inq_saved', lang)}</h2>
        <p>{tr('inq_number', lang)} <b>{inquiryNumber(saved)}</b></p>
        <p>{tr('inq_saved_text', lang)}</p>
      </div>
    )
  }

  const row = (label: string, input: ReactNode) => <label className={s.field}><span>{label}</span>{input}</label>
  const optional = (label: string) => `${label} (${tr('inq_optional', lang)})`
  const byWhatsapp = [about, form.name, form.phone, form.email, form.country, form.date, form.group && `${tr('inq_group', lang)}: ${form.group}`, message].filter(Boolean).join('\n')
  return (
    <form className={s.form} onSubmit={e => void submit(e)} onFocus={() => { if (!opened.current) { opened.current = true; track('form', { l: 'open' }) } }}>
      <fieldset disabled={sending}>
        {row(tr('inq_name', lang), <input required maxLength={100} autoComplete="name" {...field('name')} />)}
        {row(tr('inq_phone', lang), <input type="tel" maxLength={40} autoComplete="tel" {...field('phone')} />)}
        {row(tr('inq_email', lang), <input type="email" maxLength={200} autoComplete="email" {...field('email')} />)}
        <p className={s.hint}>{tr('inq_contact_hint', lang)}</p>
        {applying ? (
          <>
            {row(optional(tr('inq_province', lang)), <input maxLength={100} {...field('province')} />)}
            {row(optional(tr('inq_specialties', lang)), <input maxLength={300} {...field('specialties')} />)}
          </>
        ) : (
          <div className={s.three}>
            {row(optional(tr('inq_country', lang)), <input maxLength={100} autoComplete="country-name" {...field('country')} />)}
            {row(optional(tr('inq_date', lang)), <input type="date" max="2999-12-31" {...field('date')} />)}
            {row(optional(tr('inq_group', lang)), <input type="number" inputMode="numeric" min={1} max={100} step={1} {...field('group')} />)}
          </div>
        )}
        {row(applying ? optional(tr('inq_about_you', lang)) : tr('inq_message', lang), <textarea required={!applying} rows={4} maxLength={2500} {...field('message')} />)}
      </fieldset>
      {problem && (
        <div ref={alert} className={s.problem} role="alert">
          <b>{tr(problem === 'failed' ? 'inq_unsure' : 'inq_not_saved', lang)}</b>
          <p>{tr(`inq_problem_${problem}`, lang)}</p>
          {problem !== 'contact' && problem !== 'empty' && <a href={whatsappUrl(byWhatsapp)} target="_blank" rel="noopener noreferrer">{tr('inq_by_whatsapp', lang)}</a>}
        </div>
      )}
      <button type="submit" className={site.btn} disabled={sending}>{tr(sending ? 'inq_sending' : 'inq_submit', lang)}</button>
    </form>
  )
}
