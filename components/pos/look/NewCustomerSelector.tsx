'use client'

import { useState } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { say, t, type PosWord } from '@/lib/pos-i18n'
import { TIER_META } from '@/lib/loyalty'
import { PRESET_TAGS, useAddCustomer, useCustomerSearch, type AddCustomerModalProps, type CustomerSelectorProps } from '@/components/pos/terminal/useCustomers'
import { Dialog } from '@/components/pos/look/Dialog'
import { num } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

// the database keeps the Thai words; only what is shown is translated
const TAG_WORD: Record<string, PosWord> = { 'ลูกค้าประจำ': 'dRegular', 'ชอบลาเต้': 'tagLatte', 'นักท่องเที่ยว': 'tagTourist', 'ไม่ดื่มคาเฟอีน': 'tagNoCaffeine' }

export function NewCustomerSelector({ shopId, onSelect, onClose }: CustomerSelectorProps) {
  const { lang } = useLang()
  const s = useCustomerSearch()
  const [showAdd, setShowAdd] = useState(false)
  if (showAdd) return <NewAddCustomer shopId={shopId} initialPhone={s.q} onSave={c => { onSelect(c); onClose() }} onClose={() => setShowAdd(false)} />
  return (
    <Dialog ownKeys title={t('pickCustomer', lang)} onClose={onClose}
      foot={<button className={css.btn} onClick={() => setShowAdd(true)}>+ {t('addCustomer', lang)}</button>}>
      <form className={css.row} onSubmit={e => { e.preventDefault(); void s.doSearch() }}>
        <input data-autofocus className={`${css.field} ${css.grow}`} inputMode="tel" value={s.q} onChange={e => s.handleInput(e.target.value)}
          aria-label={t('customerPhone', lang)} placeholder={t('phoneFull', lang)} />
        <button type="submit" className={css.btnMain} disabled={s.loading}>{t('find', lang)}</button>
      </form>
      {s.err && <div role="alert" className={css.alert}>{say(s.err, lang)}</div>}
      {s.loading ? <div className={css.empty}>{t('loading', lang)}</div>
        : s.customers.length === 0 ? <div className={css.empty}>{t(s.searched ? 'noCustomer' : 'searchHint', lang)}</div>
        : s.customers.map(c => (
          <button key={c.id} className={css.bank} onClick={() => { onSelect(c); onClose() }}>
            <span className={css.grow}>
              <span className={css.strong}>{c.name ?? '—'}</span>
              <span className={css.sec} style={{ display: 'block' }}>
                {c.vip_tier !== 'regular' && `${TIER_META[c.vip_tier].label} · `}{num(c.loyalty_points)} {t('points', lang)}{c.is_birthday_today && ` · ${t('birthday', lang)}`}
              </span>
            </span>
          </button>
        ))}
    </Dialog>
  )
}

function NewAddCustomer({ shopId, onSave, onClose, initialPhone }: AddCustomerModalProps) {
  const { lang } = useLang()
  const a = useAddCustomer({ shopId, onSave, initialPhone })
  return (
    <Dialog ownKeys title={t('addCustomer', lang)} onClose={onClose}
      foot={<>
        {a.err && <div role="alert" className={css.alert}>{say(a.err, lang)}</div>}
        <button className={css.btnMain} onClick={a.handleSave} disabled={a.saving}>{t(a.saving ? 'saving' : 'save', lang)}</button>
        <button className={css.btn} onClick={onClose}>{t('cancel', lang)}</button>
      </>}>
      <label className={css.label}>{t('phone', lang)}<input className={css.field} type="tel" value={a.phone} onChange={e => a.setPhone(e.target.value)} /></label>
      <label className={css.label}>{t('customerName', lang)}<input data-autofocus className={css.field} value={a.name} onChange={e => a.setName(e.target.value)} /></label>
      <label className={css.label}>{t('email', lang)}<input className={css.field} type="email" value={a.email} onChange={e => a.setEmail(e.target.value)} /></label>
      <label className={css.label}>{t('birthDate', lang)}<input className={css.field} type="date" value={a.birthday} onChange={e => a.setBirthday(e.target.value)} /></label>
      <div className={css.options} role="group" aria-label={t('tags', lang)}>
        {PRESET_TAGS.map(tag => {
          const on = a.tags.includes(tag)
          return <button key={tag} aria-pressed={on} className={on ? css.on : ''} onClick={() => a.toggleTag(tag)}>{Object.hasOwn(TAG_WORD, tag) ? t(TAG_WORD[tag], lang) : tag}</button>
        })}
      </div>
      <label className={css.label}>{t('aboutCustomer', lang)}<textarea className={css.field} rows={2} value={a.notes} onChange={e => a.setNotes(e.target.value)} /></label>
    </Dialog>
  )
}
