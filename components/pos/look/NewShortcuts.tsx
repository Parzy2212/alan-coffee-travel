'use client'

import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { SHORTCUTS, type ShortcutGroup } from '@/lib/pos-shortcuts'
import { Dialog } from '@/components/pos/look/Dialog'
import css from '@/app/pos/look.module.css'

const GROUPS: { group: ShortcutGroup; word: 'kSelling' | 'kQuick' | 'shortcuts' }[] = [
  { group: 'Solo', word: 'kSelling' }, { group: 'Payment', word: 'kQuick' }, { group: 'Classic', word: 'shortcuts' },
]

export function NewShortcuts({ onClose }: { onClose: () => void }) {
  const { lang } = useLang()
  return (
    // no ownKeys: the POS shortcuts know this window, so F1 and ? close it too
    <Dialog title={t('shortcuts', lang)} onClose={onClose}>
      {GROUPS.map(g => (
        <div key={g.group}>
          <div className={css.groupTitle}>{t(g.word, lang)}</div>
          {SHORTCUTS.filter(s => s.group === g.group).map((s, i) => (
            <div key={i} className={css.total}>
              <span>{'word' in s ? t(s.word, lang) : s.amount}</span>
              <span className={css.row}>{s.keys.map(k => <kbd key={k} className={css.tag}>{k}</kbd>)}</span>
            </div>
          ))}
        </div>
      ))}
    </Dialog>
  )
}
