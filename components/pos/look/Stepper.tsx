import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { Icon } from '@/components/pos/look/icons'
import css from '@/app/pos/look.module.css'

export function Stepper({ value, min, max, onChange, name }: {
  value: number; min: number; max: number; onChange: (next: (n: number) => number) => void; name: string
}) {
  const { lang } = useLang()
  return (
    <div className={css.stepper}>
      <button className={css.icon} disabled={value <= min} onClick={() => onChange(n => Math.max(min, n - 1))} aria-label={`${name}: ${t('less', lang)}`}><Icon name="minus" /></button>
      <b>{value}</b>
      <button className={css.icon} disabled={value >= max} onClick={() => onChange(n => Math.min(max, n + 1))} aria-label={`${name}: ${t('add', lang)}`}><Icon name="plus" /></button>
    </div>
  )
}
