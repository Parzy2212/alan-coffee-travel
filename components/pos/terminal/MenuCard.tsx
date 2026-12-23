'use client'

import React, { useState } from 'react'
import type { Lang } from '@/contexts/LanguageContext'
import { getMenuName } from '@/lib/menu-i18n'
import type { Recipe } from '@/components/pos/terminal/types'
import { GOLD } from '@/components/pos/terminal/helpers'

export const MenuCard = React.memo(function MenuCard({ recipe, lang, pinned, shortcutKey, onAdd, onPin }: {
  recipe: Recipe; lang: Lang; pinned?: boolean; shortcutKey?: number | null
  onAdd: (recipe: Recipe) => void; onPin?: (id: string) => void
}) {
  const [hovered, setHovered] = useState(false)
  const displayName = getMenuName(recipe, lang)
  const altName = lang !== 'en' ? recipe.product_name : (recipe.product_name_lo ?? null)
  return (
    <div style={{ position: 'relative' }}>
      <button onClick={() => onAdd(recipe)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} style={{
        backgroundColor: hovered ? '#1e1b13' : (pinned ? '#1b1800' : '#1a1a1a'),
        border: `1px solid ${hovered ? GOLD : pinned ? `${GOLD}55` : 'rgba(255,255,255,0.08)'}`,
        borderRadius: 8, padding: recipe.image_url ? '0' : '14px 12px', textAlign: 'left',
        cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 0,
        transition: 'all 0.15s', width: '100%', overflow: 'hidden',
      }}>
        {recipe.image_url && (
          <div style={{ width: '100%', height: 80, overflow: 'hidden', flexShrink: 0 }}>
            <img src={recipe.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </div>
        )}
        <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>
          {recipe.category && (
            <span style={{ fontSize: 10, color: GOLD, letterSpacing: '1.5px', textTransform: 'uppercase', fontWeight: 600 }}>{recipe.category}</span>
          )}
          <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', lineHeight: 1.3, fontFamily: 'var(--font-heading)' }}>{displayName}</span>
          {altName && altName !== displayName && (
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', lineHeight: 1.2 }}>{altName}</span>
          )}
          <span style={{ fontSize: 15, fontWeight: 800, color: GOLD, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {recipe.variants.length > 1 && <span style={{ fontSize: 11, fontWeight: 500, marginRight: 4, opacity: 0.75 }}>เริ่มต้น</span>}
            {recipe.price_lak.toLocaleString('en-US')}
            <span style={{ fontSize: 11, fontWeight: 500, marginLeft: 3, opacity: 0.75 }}>LAK</span>
          </span>
        </div>
      </button>

      {/* Keyboard shortcut badge */}
      {shortcutKey && (
        <span style={{
          position: 'absolute', top: 5, left: 5,
          backgroundColor: 'rgba(0,0,0,0.7)', color: 'rgba(255,255,255,0.5)',
          fontSize: 9, fontWeight: 700, fontFamily: 'monospace',
          padding: '1px 5px', borderRadius: 4, pointerEvents: 'none',
          border: '1px solid rgba(255,255,255,0.12)',
        }}>{shortcutKey}</span>
      )}

      {/* Pin toggle */}
      {onPin && (
        <button
          onClick={e => { e.stopPropagation(); onPin(recipe.id) }}
          title={pinned ? 'Unpin' : 'Pin to top'}
          style={{
            position: 'absolute', top: 4, right: 4,
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: 13, lineHeight: 1, padding: 3,
            opacity: pinned ? 1 : 0,
            transition: 'opacity 0.15s',
          }}
          onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
          onMouseLeave={e => (e.currentTarget.style.opacity = pinned ? '1' : '0')}
          className="menu-pin-btn"
        >
          {pinned ? '⭐' : '☆'}
        </button>
      )}
    </div>
  )
})
