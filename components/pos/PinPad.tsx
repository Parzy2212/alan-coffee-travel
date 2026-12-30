'use client'

import { useState } from 'react'
import { usePinPad, PIN_LENGTH, type PinPadProps } from '@/components/pos/terminal/usePinPad'

const GOLD = '#c9a84c'

const SHAKE_CSS = `
@keyframes pinShake {
  0%,100% { transform: translateX(0); }
  15%      { transform: translateX(-8px); }
  30%      { transform: translateX(8px); }
  45%      { transform: translateX(-6px); }
  60%      { transform: translateX(6px); }
  75%      { transform: translateX(-3px); }
  90%      { transform: translateX(3px); }
}
@keyframes pinSuccess {
  0%   { background: rgba(76,186,127,0);  }
  30%  { background: rgba(76,186,127,0.25); }
  100% { background: rgba(76,186,127,0);  }
}
`

const NUMPAD = ['1','2','3','4','5','6','7','8','9','','0','⌫'] as const

export function PinPad(props: PinPadProps) {
  const { pin, status, employeeName, shake, problem, handleKey } = usePinPad(props)
  const [forgotOpen, setForgotOpen] = useState(false)

  const dots = Array.from({ length: PIN_LENGTH }, (_, i) => i < pin.length)

  const dotColor = status === 'error'   ? '#ff6b6b'
                 : status === 'success' ? '#4cba7f'
                 : GOLD

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      backgroundColor: '#000',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      fontFamily: 'var(--font-body, Inter, sans-serif)',
    }}>
      <style>{SHAKE_CSS}</style>

      {/* Success flash overlay */}
      {status === 'success' && (
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          animation: 'pinSuccess 1.2s ease forwards',
        }} />
      )}

      <div style={{ marginBottom: 48, textAlign: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'white', letterSpacing: '-0.5px', userSelect: 'none' }}>
          ALAN <span style={{ color: GOLD }}>Cafe OS</span>
        </div>
      </div>

      {/* Heading */}
      <div style={{ textAlign: 'center', marginBottom: 32 }}>
        {status === 'success' ? (
          <>
            <div style={{ fontSize: 36, marginBottom: 10 }}>👋</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#4cba7f' }}>สวัสดี {employeeName}!</div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'white', marginBottom: 8 }}>ยินดีต้อนรับ</div>
            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)' }}>กรุณาใส่ PIN เพื่อเริ่มทำงาน</div>
          </>
        )}
      </div>

      {/* PIN dots */}
      <div
        style={{
          display: 'flex', gap: 16, marginBottom: 36,
          animation: shake ? 'pinShake 0.55s ease' : 'none',
        }}
      >
        {dots.map((filled, i) => (
          <div key={i} style={{
            width: 18, height: 18, borderRadius: '50%',
            backgroundColor: filled ? dotColor : 'transparent',
            border: `2px solid ${filled ? dotColor : 'rgba(255,255,255,0.2)'}`,
            transition: 'all 0.12s',
            boxShadow: filled ? `0 0 10px ${dotColor}66` : 'none',
          }} />
        ))}
      </div>

      {/* Error message */}
      {status === 'error' && (
        <div style={{ color: '#ff6b6b', fontSize: 13, marginBottom: 20, fontWeight: 600 }}>
          {problem ?? 'PIN ไม่ถูกต้อง'}
        </div>
      )}

      {/* Numpad */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(3, 80px)',
        gap: 10,
      }}>
        {NUMPAD.map((key, i) => {
          const isEmpty = key === ''
          const isBackspace = key === '⌫'
          const disabled = status === 'checking' || status === 'success'

          return (
            <button
              key={i}
              onClick={() => !isEmpty && handleKey(key)}
              disabled={disabled || isEmpty}
              style={{
                width: 80, height: 80, borderRadius: 14,
                backgroundColor: isEmpty ? 'transparent' : isBackspace
                  ? 'rgba(255,255,255,0.04)'
                  : 'rgba(255,255,255,0.07)',
                border: isEmpty ? 'none' : '1px solid rgba(255,255,255,0.08)',
                color: isBackspace ? 'rgba(255,255,255,0.5)' : 'white',
                fontSize: isBackspace ? 20 : 24,
                fontWeight: isBackspace ? 400 : 600,
                cursor: (disabled || isEmpty) ? 'default' : 'pointer',
                fontFamily: 'inherit',
                transition: 'background-color 0.1s, transform 0.08s',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                WebkitTapHighlightColor: 'transparent',
                userSelect: 'none',
              }}
              onMouseDown={e => {
                if (!isEmpty && !disabled) e.currentTarget.style.backgroundColor =
                  isBackspace ? 'rgba(255,255,255,0.08)' : `rgba(201,168,76,0.18)`
              }}
              onMouseUp={e => {
                e.currentTarget.style.backgroundColor =
                  isEmpty ? 'transparent' : isBackspace
                    ? 'rgba(255,255,255,0.04)'
                    : 'rgba(255,255,255,0.07)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.backgroundColor =
                  isEmpty ? 'transparent' : isBackspace
                    ? 'rgba(255,255,255,0.04)'
                    : 'rgba(255,255,255,0.07)'
              }}
            >
              {key}
            </button>
          )
        })}
      </div>

      {/* Checking indicator */}
      {status === 'checking' && (
        <div style={{ marginTop: 20, color: 'rgba(255,255,255,0.3)', fontSize: 13 }}>
          กำลังตรวจสอบ...
        </div>
      )}

      {/* Forgot PIN */}
      {status !== 'success' && (
        <button
          onClick={() => setForgotOpen(true)}
          style={{
            marginTop: 28, background: 'none', border: 'none',
            color: 'rgba(255,255,255,0.22)', fontSize: 12, cursor: 'pointer',
            fontFamily: 'inherit', letterSpacing: '0.3px',
          }}
        >
          ลืม PIN?
        </button>
      )}

      {forgotOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 10000,
          backgroundColor: 'rgba(0,0,0,0.85)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div style={{
            backgroundColor: '#111', border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 16, padding: 28, width: '100%', maxWidth: 380,
            fontFamily: 'inherit',
          }}>

            <div style={{ fontSize: 16, fontWeight: 700, color: 'white', marginBottom: 10 }}>ลืม PIN?</div>
            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', marginBottom: 20, lineHeight: 1.7 }}>
              ให้เจ้าของร้านหรือผู้จัดการตั้ง PIN ใหม่ให้ที่หลังบ้าน<br />
              <strong style={{ color: GOLD }}>พนักงาน &gt; รายชื่อและ PIN</strong> แล้วกดเปลี่ยน PIN ของคุณ
            </div>
            <button onClick={() => setForgotOpen(false)} style={{ width: '100%', padding: '13px 0', borderRadius: 9, border: 'none', backgroundColor: GOLD, color: '#000', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>เข้าใจแล้ว</button>
          </div>
        </div>
      )}
    </div>
  )
}
