'use client'

import { useState, type ComponentProps } from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { getMenuName } from '@/lib/menu-i18n'
import { HELD_PRACTICE } from '@/components/pos/terminal/helpers'
import type { HeldOrdersModal } from '@/components/pos/terminal/HeldOrdersModal'
import type { HoldModal } from '@/components/pos/terminal/HoldModal'
import { useHeldList, heldLong, heldWhen, type HeldSort } from '@/components/pos/terminal/useHeldList'
import { Dialog } from '@/components/pos/look/Dialog'
import { Icon } from '@/components/pos/look/icons'
import { kip } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

export function NewHeldOrdersModal({ heldOrders, onResume, onDelete, onClose, onSold, resumingId, error, loadError }: ComponentProps<typeof HeldOrdersModal>) {
  const { lang } = useLang()
  const { search, setSearch, sort, setSort, filtered } = useHeldList(heldOrders)
  const [asked, setAsked] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  return (
    <Dialog title={`${t('heldBills', lang)}${heldOrders.length > 0 ? ` ${heldOrders.length}` : ''}`} sub={t('heldHint', lang)} onClose={onClose}
      foot={<>
        {(error || loadError) && <div role="alert" className={css.alert}>{error ?? loadError}</div>}
        {/* many look for a paid bill in here first, so the way there starts here */}
        <button className={css.btn} disabled={resumingId !== null} onClick={onSold}>{t('soldBills', lang)}</button>
      </>}>
      {heldOrders.length > 0 && (
        <div className={css.row}>
          <input type="search" className={`${css.field} ${css.grow}`} value={search} onChange={e => setSearch(e.target.value)} placeholder={t('heldSearch', lang)} aria-label={t('heldSearch', lang)} />
          <select className={css.field} style={{ width: 'auto' }} value={sort} onChange={e => setSort(e.target.value as HeldSort)} aria-label={t('sortBy', lang)}>
            <option value="recent">{t('newest', lang)}</option>
            <option value="oldest">{t('oldest', lang)}</option>
            <option value="name">{t('byName', lang)}</option>
          </select>
        </div>
      )}
      {filtered.length === 0 && !loadError && <div className={css.empty}>{search ? t('notFound', lang, { q: search }) : t('noHeld', lang)}</div>}
      {filtered.map(held => {
        const names = [held.table_number && t('tableN', lang, { n: held.table_number }), held.customer_name].filter(Boolean).join(' · ')
        return (
          <div key={held.id}>
            <div className={css.row}>
              <span className={`${css.strong} ${css.grow} ${css.wrap}`}>{names || t('noName', lang)}</span>
              {held.note === HELD_PRACTICE && <span className={css.tag}>{t('testBill', lang)}</span>}
              {heldLong(held.created_at) && <span className={css.tag}>{t('heldLong', lang)}</span>}
            </div>
            <div className={css.sec}>
              {t('nItems', lang, { n: held.cart_items.reduce((s, i) => s + i.qty, 0) })} · {kip(held.total_lak, lang)} · {t('heldAt', lang, { t: heldWhen(held.created_at) })}
            </div>
            <div className={`${css.sec} ${css.wrap}`}>
              {held.cart_items.slice(0, 3).map(i => `${i.qty}× ${getMenuName(i.recipe, lang)}`).join(', ')}{held.cart_items.length > 3 && ` +${held.cart_items.length - 3}`}
            </div>
            {asked === held.id ? <div className={css.row} style={{ marginTop: 8 }}>
              <span className={css.grow}>{t('deleteHeldAsk', lang)}</span>
              <button className={css.btnBad} style={{ minHeight: 44 }} disabled={deleting}
                onClick={async () => { setDeleting(true); await onDelete(held.id); setDeleting(false); setAsked(null) }}>{t('deleteIt', lang)}</button>
              <button className={css.btn} disabled={deleting} onClick={() => setAsked(null)}>{t('keepIt', lang)}</button>
            </div> : <div className={css.row} style={{ marginTop: 8 }}>
              <button className={`${css.btnMain} ${css.grow}`} disabled={resumingId !== null} onClick={async () => { if (await onResume(held)) onClose() }}>{t(resumingId === held.id ? 'resuming' : 'resume', lang)}</button>
              <button className={css.btn} disabled={resumingId !== null} onClick={() => setAsked(held.id)} aria-label={`${t('remove', lang)}: ${names || t('noName', lang)}`}><Icon name="trash" /></button>
            </div>}
          </div>
        )
      })}
    </Dialog>
  )
}

export function NewHoldModal({ onConfirm, onClose, saving, error }: ComponentProps<typeof HoldModal>) {
  const { lang } = useLang()
  const [table, setTable] = useState('')
  const [name, setName] = useState('')
  const filled = table.trim() !== '' || name.trim() !== ''
  return (
    <Dialog narrow title={t('holdBill', lang)} sub={t('holdFor', lang)} onClose={onClose}
      foot={<>
        {error && <div role="alert" className={css.alert}>{error}</div>}
        {!filled && <div className={css.sec}>{t('holdNeed', lang)}</div>}
        <button className={`${css.btnMain} ${css.big}`} disabled={saving || !filled} onClick={() => onConfirm(table.trim(), name.trim())}>{t(saving ? 'saving' : 'holdBill', lang)}</button>
      </>}>
      <label className={css.label}>{t('table', lang)}<input className={css.field} value={table} onChange={e => setTable(e.target.value)} data-autofocus /></label>
      <label className={css.label}>{t('customerName', lang)}<input className={css.field} value={name} onChange={e => setName(e.target.value)} /></label>
    </Dialog>
  )
}
