'use client'

import React from 'react'
import { useLang } from '@/contexts/LanguageContext'
import { t } from '@/lib/pos-i18n'
import { getMenuName } from '@/lib/menu-i18n'
import type { Category, Recipe } from '@/components/pos/terminal/types'
import { explained } from '@/components/pos/look/ExplainMode'
import { Icon } from '@/components/pos/look/icons'
import { ItemPicture } from '@/components/pos/look/ItemPicture'
import { num } from '@/components/pos/look/words'
import { useTouchDevice } from '@/components/pos/look/use-pos-look'
import css from '@/app/pos/look.module.css'

export type MenuPanelProps = {
  // problems loading the menu or the extra shot price, each with its own retry
  notes: { text: string; onRetry: () => void }[]
  categories: Category[]
  l1Categories: Category[]
  l2Categories: Category[]
  activeL1: string
  activeL2: string | null
  selectL1: (id: string) => void
  setActiveL2: (id: string | null) => void
  loading: boolean
  searchQuery: string
  recipes: Recipe[]
  pinnedIds: string[]
  qtyInBill: Map<string, number>
  onAdd: (recipe: Recipe) => void
  onPin: (id: string) => void
}

export function MenuPanel(p: MenuPanelProps) {
  const { lang } = useLang()
  const touch = useTouchDevice()
  const label = (c: Category) => (lang === 'lo' && c.name_lo) || c.name
  const categoryName = new Map(p.categories.map(c => [c.id, c.name]))
  const tab = (on: boolean) => ({ 'aria-pressed': on, className: on ? css.on : '' })
  return (
    <>
      <nav className={css.rail} {...explained('category')}>
        <button {...tab(p.activeL1 === 'All')} onClick={() => p.selectL1('All')}>{t('all', lang)}</button>
        {p.l1Categories.map(c => <button key={c.id} {...tab(p.activeL1 === c.id)} onClick={() => p.selectL1(c.id)}>{label(c)}</button>)}
      </nav>
      <div className={css.middle}>
        {p.notes.map(n => (
          <div key={n.text} role="alert" className={css.warn} {...explained('notice')}>
            <span className={css.grow}>{n.text}</span>
            <button className={css.warnBtn} onClick={n.onRetry}>{t('retry', lang)}</button>
          </div>
        ))}
        {p.l2Categories.length > 0 && (
          <div className={css.subRail} {...explained('category')}>
            {p.l2Categories.map(c => <button key={c.id} {...tab(p.activeL2 === c.id)} onClick={() => p.setActiveL2(p.activeL2 === c.id ? null : c.id)}>{label(c)}</button>)}
          </div>
        )}
        {!p.loading && p.recipes.length === 0
          ? <div className={css.empty}>{p.searchQuery ? t('notFound', lang, { q: p.searchQuery }) : t(p.activeL1 === 'All' && !p.notes.length ? 'noMenu' : 'noItems', lang)}</div>
          : (
            <div className={css.grid}>
              {p.loading
                ? Array.from({ length: 10 }, (_, i) => <div key={i} className={css.skeleton} />)
                : p.recipes.map((r, i) => (
                  <ItemCard key={r.id} recipe={r} categoryName={categoryName.get(r.category_id ?? '') ?? ''} pinned={p.pinnedIds.includes(r.id)}
                    shortcutKey={!touch && i < 9 ? i + 1 : null} qty={p.qtyInBill.get(r.id) ?? 0} onAdd={p.onAdd} onPin={p.onPin} />
                ))}
            </div>
          )}
      </div>
    </>
  )
}

const ItemCard = React.memo(function ItemCard({ recipe, categoryName, pinned, shortcutKey, qty, onAdd, onPin }: {
  recipe: Recipe; categoryName: string; pinned: boolean; shortcutKey: number | null; qty: number
  onAdd: (recipe: Recipe) => void; onPin: (id: string) => void
}) {
  const { lang } = useLang()
  const name = getMenuName(recipe, lang)
  const other = lang !== 'en' ? recipe.product_name : recipe.product_name_lo
  return (
    <div className={css.item}>
      <button {...explained('item')} className={`${css.itemMain} ${qty > 0 ? css.inBill : ''}`} onClick={() => onAdd(recipe)}>
        <ItemPicture recipe={recipe} name={name} categoryName={categoryName} />
        <span className={css.itemName}>{name}</span>
        {other && other !== name && <span className={css.itemAlt}>{other}</span>}
        <span className={css.itemPrice}>{recipe.variants.length > 1 && `${t('from', lang)} `}{num(recipe.price_lak)}</span>
      </button>
      <span className={css.itemCorner}>
        {shortcutKey && <span className={`${css.itemKey} ${css.wideOnly}`} aria-hidden="true">{shortcutKey}</span>}
        {qty > 0 && <span className={css.itemQty}>{qty}</span>}
      </span>
      <button {...explained('pin')} className={`${css.star} ${pinned ? css.starOn : ''}`} onClick={() => onPin(recipe.id)} aria-pressed={pinned}
        aria-label={`${t(pinned ? 'unpin' : 'pin', lang)}: ${name}`} title={t(pinned ? 'unpin' : 'pin', lang)}><Icon name="star" filled={pinned} /></button>
    </div>
  )
})
