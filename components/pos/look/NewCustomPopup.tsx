'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { getMenuName } from '@/lib/menu-i18n'
import { useCustomPopup, SWEETNESS_OPTIONS, TEMP_OPTIONS, NOTE_CHIPS, type CustomPopupProps } from '@/components/pos/terminal/useCustomPopup'
import { Dialog } from '@/components/pos/look/Dialog'
import { Stepper } from '@/components/pos/look/Stepper'
import { kip, num, storedWord } from '@/components/pos/look/words'
import css from '@/app/pos/look.module.css'

export function NewCustomPopup(props: CustomPopupProps) {
  const { recipe, shotPrice, onClose, initialQty } = props
  const { lang } = useLang()
  const p = useCustomPopup(props, true)
  const name = getMenuName(recipe, lang)
  const pick = (on: boolean) => ({ 'aria-pressed': on, className: on ? css.on : '' })

  return (
    <Dialog title={name} sub={kip(p.variant?.price_lak ?? recipe.price_lak, lang)} onClose={onClose}
      foot={
        <button className={`${css.btnMain} ${css.big}`} onClick={p.handleConfirm} disabled={!p.tempChosen}>
          {p.tempChosen ? `${t(initialQty === undefined ? 'addToBill' : 'saveChange', lang)} · ${kip(p.total, lang)}` : t('chooseTemp', lang)}
        </button>
      }>
      <section>
        <div className={css.groupTitle}>{t('temperature', lang)}</div>
        <div className={css.options}>
          {p.tempVariants.length > 0
            ? p.tempVariants.map(v => (
              <button key={v.id} {...pick(p.tempChosen && p.variantId === v.id)} onClick={() => p.setVariantId(v.id)}>
                {t(v.kind === 'iced' ? 'iced' : 'hot', lang)}<small>{num(v.price_lak)}</small>
              </button>
            ))
            : TEMP_OPTIONS.map(o => <button key={o.value} {...pick(p.tempChosen && p.temp === o.value)} onClick={() => p.setTemp(o.value)}>{storedWord(o.value, lang)}</button>)}
        </div>
      </section>
      <section>
        <div className={css.groupTitle}>{t('sweetness', lang)}</div>
        <div className={css.options}>
          {SWEETNESS_OPTIONS.map(o => (
            <button key={o.value} {...pick(p.sweetness === o.value)} onClick={() => p.setSweetness(o.value)}>
              {storedWord(o.value, lang)}{o.value === p.defaultSweet && <small>{t('usual', lang)}</small>}
            </button>
          ))}
        </div>
      </section>
      {shotPrice != null && (
        <div className={css.stepBig}>
          <div><div className={css.strong}>{t('extraShot', lang)}</div><div className={css.sec}>{t('perShot', lang, { n: num(shotPrice) })}</div></div>
          <Stepper value={p.shots} min={0} max={9} onChange={p.setShots} name={t('extraShot', lang)} />
        </div>
      )}
      <div className={css.stepBig}>
        <div className={css.strong}>{t('qty', lang)}</div>
        <Stepper value={p.qty} min={1} max={99} onChange={p.setQty} name={t('qty', lang)} />
      </div>
      <section>
        <button className={`${css.btn} ${css.wide}`} aria-expanded={p.noteOpen} onClick={() => p.setNoteOpen(v => !v)}>{t('noteOptional', lang)}</button>
        {p.noteOpen && (
          <div style={{ marginTop: 8 }}>
            <textarea className={css.field} rows={2} maxLength={50} aria-label={t('noteOptional', lang)} value={p.note} onChange={e => p.setNote(e.target.value)} />
            <div className={css.row}>
              {NOTE_CHIPS.map(chip => (
                <button key={chip} className={css.btn} onClick={() => p.setNote(prev => {
                  const sep = prev.trim() ? ', ' : ''
                  return (prev.trim() + sep + chip).slice(0, 50)
                })}>{storedWord(chip, lang)}</button>
              ))}
              <span className={css.sec} style={{ marginLeft: 'auto' }}>{p.note.length}/50</span>
            </div>
          </div>
        )}
      </section>
    </Dialog>
  )
}
