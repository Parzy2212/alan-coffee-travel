'use client'

import type { CartItem } from '@/components/pos/terminal/types'
import { GOLD, lineUnitPrice } from '@/components/pos/terminal/helpers'

const CART_BOUNCE_CSS = `
@keyframes cart-icon-bounce {
  0%, 100% { transform: translateY(0); }
  45% { transform: translateY(-14px); }
  65% { transform: translateY(-8px); }
}
@media (prefers-reduced-motion: reduce) {
  .cart-icon-bounce { animation: none !important; }
}
`

export function EmptyCartState() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100%', gap: 16,
      userSelect: 'none',
    }}>
      <style>{CART_BOUNCE_CSS}</style>
      <div className="cart-icon-bounce" style={{
        fontSize: 60,
        animation: 'cart-icon-bounce 2.4s cubic-bezier(0.4,0,0.2,1) infinite',
        lineHeight: 1,
      }}>🛒</div>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: 'rgba(255,255,255,0.35)', marginBottom: 6 }}>
          ยังไม่มีรายการในตะกร้า
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.18)' }}>
          เลือกเมนูจากด้านซ้ายเพื่อเริ่ม
        </div>
      </div>
    </div>
  )
}

export function CartItemCard({
  item, onDecrement, onIncrement, onEdit, onDelete,
}: {
  item: CartItem
  onDecrement: () => void
  onIncrement: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div style={{
      backgroundColor: 'rgba(255,255,255,0.04)',
      borderRadius: 14,
      border: '1px solid rgba(255,255,255,0.07)',
      overflow: 'hidden',
      transition: 'border-color 0.15s',
    }}>
      {/* ── Top row: image + name + customization ── */}
      <div style={{ display: 'flex', gap: 12, padding: '14px 14px 0' }}>
        {/* Image circle */}
        {item.recipe.image_url ? (
          <img
            src={item.recipe.image_url}
            alt=""
            style={{
              width: 40, height: 40, borderRadius: '50%',
              objectFit: 'cover', flexShrink: 0,
              border: '1.5px solid rgba(201,168,76,0.2)',
            }}
          />
        ) : (
          <div style={{
            width: 40, height: 40, borderRadius: '50%', flexShrink: 0,
            backgroundColor: 'rgba(201,168,76,0.1)',
            border: '1px solid rgba(201,168,76,0.18)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 20,
          }}>☕</div>
        )}
        {/* Text */}
        <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
          <div style={{
            display: 'flex', justifyContent: 'space-between',
            alignItems: 'flex-start', gap: 6,
          }}>
            <div style={{
              fontSize: 15, fontWeight: 600, color: '#fff',
              lineHeight: 1.3, overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
            }}>
              {item.recipe.product_name}
            </div>
            <div style={{
              fontSize: 12, color: 'rgba(255,255,255,0.35)',
              flexShrink: 0, fontWeight: 600, marginTop: 1,
            }}>× {item.qty}</div>
          </div>
          {item.customization && (
            <div style={{
              fontSize: 12, color: 'rgba(255,255,255,0.38)',
              marginTop: 4, lineHeight: 1.4,
              overflow: 'hidden', textOverflow: 'ellipsis',
              display: '-webkit-box', WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical' as const,
            }}>
              {item.customization}
            </div>
          )}
        </div>
      </div>

      {/* ── Divider ── */}
      <div style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', margin: '0 14px' }} />

      {/* ── Bottom row: qty controls + price + actions ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '10px 12px',
      }}>
        {/* − qty + */}
        <button
          onClick={onDecrement}
          aria-label="ลดจำนวน"
          style={{
            width: 34, height: 34, borderRadius: 8, flexShrink: 0,
            border: '1px solid rgba(255,255,255,0.1)',
            backgroundColor: 'rgba(255,255,255,0.04)',
            color: item.qty <= 1 ? 'rgba(255,255,255,0.2)' : '#fff',
            fontSize: 20, fontWeight: 300, cursor: item.qty <= 1 ? 'default' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
        >−</button>
        <span style={{
          width: 30, textAlign: 'center', fontSize: 15,
          fontWeight: 700, color: '#fff', fontVariantNumeric: 'tabular-nums',
          flexShrink: 0,
        }}>{item.qty}</span>
        <button
          onClick={onIncrement}
          aria-label="เพิ่มจำนวน"
          style={{
            width: 34, height: 34, borderRadius: 8, flexShrink: 0,
            border: `1px solid rgba(201,168,76,0.35)`,
            backgroundColor: 'rgba(201,168,76,0.08)',
            color: GOLD, fontSize: 20, fontWeight: 300, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
        >+</button>

        {/* Total */}
        <div style={{
          flex: 1, textAlign: 'right',
          fontSize: 14, fontWeight: 700, color: GOLD,
          fontVariantNumeric: 'tabular-nums', paddingRight: 4,
        }}>
          {(lineUnitPrice(item) * item.qty).toLocaleString('en-US')} ₭
        </div>

        {/* Edit */}
        <button
          onClick={onEdit}
          aria-label="แก้ไข"
          style={{
            width: 44, height: 44, borderRadius: 10, flexShrink: 0,
            border: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: 'rgba(255,255,255,0.03)',
            color: 'rgba(255,255,255,0.45)', fontSize: 14, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = '#fff' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'rgba(255,255,255,0.45)' }}
        >✏️</button>

        {/* Delete */}
        <button
          onClick={onDelete}
          aria-label="ลบ"
          style={{
            width: 44, height: 44, borderRadius: 10, flexShrink: 0,
            border: '1px solid rgba(220,80,80,0.2)',
            backgroundColor: 'rgba(220,80,80,0.05)',
            color: '#e07070', fontSize: 16, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.12s',
          }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.12)' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(220,80,80,0.05)' }}
        >🗑️</button>
      </div>
    </div>
  )
}
