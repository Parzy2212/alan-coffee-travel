'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

const LS_FIRST  = 'alan_welcome_first_seen'
const LS_DIMISS = 'alan_welcome_dismissed'
const SEVEN_DAYS = 7 * 86400000

export function WelcomeBanner() {
  const [show,     setShow]     = useState(false)
  const [shopName, setShopName] = useState('')

  useEffect(() => {
    if (localStorage.getItem(LS_DIMISS)) return

    let first = localStorage.getItem(LS_FIRST)
    if (!first) {
      first = String(Date.now())
      localStorage.setItem(LS_FIRST, first)
    }

    if (Date.now() - Number(first) >= SEVEN_DAYS) return

    setShow(true)

    supabase.from('site_settings').select('value').eq('key', 'shop_name').maybeSingle()
      .then(({ data }) => { if (data?.value) setShopName(data.value as string) })
  }, [])

  if (!show) return null

  const dismiss = () => {
    localStorage.setItem(LS_DIMISS, '1')
    setShow(false)
  }

  return (
    <div style={{
      background: 'linear-gradient(135deg, color-mix(in srgb, var(--site-river) 18%, transparent) 0%, color-mix(in srgb, var(--site-river) 6%, transparent) 100%)',
      border: '1px solid color-mix(in srgb, var(--site-river) 40%, transparent)',
      borderRadius: 14, padding: '20px 24px',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16,
    }}>
      <div>
        <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--site-text)', marginBottom: 4 }}>
          ยินดีต้อนรับสู่ Alan Cafe OS{shopName ? `, ${shopName}!` : '!'}
        </div>
        <div style={{ color: 'var(--site-sec)', fontSize: 14, marginBottom: 16 }}>
          ทำตามรายการ “เริ่มต้นใช้งาน” ด้านล่างทีละข้อ แล้วเริ่มขายได้เลย
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <a href="/pos" className="cafe-tap" style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '8px 18px', borderRadius: 8, textDecoration: 'none',
            backgroundColor: 'var(--site-river)', color: '#fff',
            fontSize: 13, fontWeight: 700,
          }}>
            ▶ เปิดทดลองใช้งาน POS
          </a>
          <button onClick={dismiss} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '8px 16px', borderRadius: 8, border: '1px solid var(--site-line)',
            backgroundColor: 'transparent', color: 'var(--site-sec)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
          }}>
            เข้าใจแล้ว ไม่ต้องแสดง
          </button>
        </div>
      </div>
      <button onClick={dismiss} style={{
        background: 'none', border: 'none', color: 'var(--site-sec)',
        fontSize: 22, cursor: 'pointer', flexShrink: 0, padding: '0 4px', lineHeight: 1,
      }}>
        ×
      </button>
    </div>
  )
}
