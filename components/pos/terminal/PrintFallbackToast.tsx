'use client'

import { useEffect } from 'react'

const FALLBACK_MSG: Record<'lo' | 'th', string> = {
  lo: 'เครื่องพิมพ์ไม่รองรับภาษาลาว — พิมพ์เป็นอังกฤษแทน',
  th: 'เครื่องพิมพ์ไม่รองรับภาษาไทย (ต้องใช้ PC874) — พิมพ์เป็นอังกฤษแทน',
}

export const FALLBACK_SHOWN_MS = 6000

export type PrintFallbackProps = {
  lang: 'lo' | 'th'
  onDismiss: () => void
  onDismissAlways: () => void
}

export function PrintFallbackToast({ lang, onDismiss, onDismissAlways }: PrintFallbackProps) {
  useEffect(() => {
    const t = setTimeout(onDismiss, FALLBACK_SHOWN_MS)
    return () => clearTimeout(t)
  }, [onDismiss])

  return (
    <div style={{
      position: 'fixed', bottom: 80, left: '50%', transform: 'translateX(-50%)',
      zIndex: 400, display: 'flex', alignItems: 'center', gap: 12,
      backgroundColor: '#1e1a10', border: '1px solid rgba(245,158,11,0.45)',
      borderRadius: 12, padding: '12px 16px', boxShadow: '0 4px 24px rgba(0,0,0,0.6)',
      maxWidth: 520, width: 'calc(100vw - 40px)',
    }}>
      <span style={{ fontSize: 16, flexShrink: 0 }}>🖨️</span>
      <span style={{ flex: 1, fontSize: 12, color: 'rgba(255,255,255,0.75)', lineHeight: 1.5 }}>
        {FALLBACK_MSG[lang]}
      </span>
      <button
        onClick={onDismissAlways}
        title="ไม่ต้องแสดงคำเตือนนี้อีก"
        style={{
          padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.12)',
          backgroundColor: 'transparent', color: 'rgba(255,255,255,0.35)',
          fontSize: 10, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
        }}
      >
        ไม่ต้องแสดงอีก
      </button>
      <button
        onClick={onDismiss}
        style={{
          background: 'none', border: 'none', color: 'rgba(255,255,255,0.25)',
          fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: '0 2px', flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  )
}
