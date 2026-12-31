'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

const GOLD = '#c9a84c'

const inp: React.CSSProperties = {
  width: '100%',
  backgroundColor: 'rgba(255,255,255,0.05)',
  border: '1px solid rgba(255,255,255,0.42)',
  borderRadius: 10,
  padding: '14px 16px',
  color: 'white',
  fontSize: 15,
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  transition: 'border-color 0.15s',
}

const COOLDOWN_SECS = 60
// the length is a Supabase setting (6 to 10 digits)
const MIN_CODE = 6, MAX_CODE = 10

const errorBox = (text: string) => text && (
  <p role="alert" style={{ color: '#ff8a80', fontSize: 14, lineHeight: 1.6, margin: '0 0 14px', textAlign: 'left' }}>{text}</p>
)

export default function ForgotPasswordPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [])

  const startCooldown = () => {
    setCooldown(COOLDOWN_SECS)
    timerRef.current = setInterval(() => {
      setCooldown(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current!)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  // The server answers the same whether the email has an account or not, so an error here is always about sending.
  const sendEmail = async (): Promise<boolean> => {
    setLoading(true)
    setError('')
    const { authClient } = await import('@/lib/supabase-auth')
    const { error: sendError } = await authClient.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/account/reset-password`,
    })
    setLoading(false)
    if (sendError) {
      setError(sendError.status === 429 ? 'ขออีเมลบ่อยเกินไป รอสักครู่แล้วลองใหม่' : 'ส่งอีเมลไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่')
      return false
    }
    startCooldown()
    return true
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || loading || cooldown > 0) return
    if (await sendEmail()) setSubmitted(true)
  }

  const handleResend = async () => {
    if (cooldown > 0 || loading) return
    setCode('')
    await sendEmail()
  }

  // The email carries a link (set a new password) and a code (sign in, password unchanged). Same token: using one ends the other.
  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length < MIN_CODE || checking) return
    setChecking(true)
    setError('')
    const { authClient } = await import('@/lib/supabase-auth')
    const { error: codeError } = await authClient.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' })
    if (codeError) {
      const refused = codeError.status === 401 || codeError.status === 403
      setError(refused ? 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว ใช้รหัสจากอีเมลฉบับล่าสุด'
        : codeError.status === 429 ? 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่' : 'เช็กรหัสไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่')
      setChecking(false)
      return
    }
    router.replace('/login') // signed in now: that page knows where each role goes
  }

  return (
    <main style={{
      minHeight: '100vh', backgroundColor: '#0a0a0a',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', padding: '20px',
    }}>
      {/* Logo */}
      <div style={{ textAlign: 'center', marginBottom: 40 }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: GOLD, fontFamily: 'var(--font-heading)', letterSpacing: '-0.5px' }}>
          ALAN
          <span style={{ color: 'rgba(201,168,76,0.8)', fontSize: 13, letterSpacing: '3px', fontWeight: 600, marginLeft: 10 }}>CafeOS</span>
        </div>
        <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 6 }}>ระบบจัดการร้านกาแฟ</p>
      </div>

      {/* Card */}
      <div style={{
        width: '100%', maxWidth: 420,
        backgroundColor: '#111',
        border: '1px solid rgba(201,168,76,0.15)',
        borderRadius: 20, padding: '40px 36px',
      }}>
        {!submitted ? (
          <>
            <h1 style={{ color: 'white', fontWeight: 800, fontSize: 24, marginBottom: 6, fontFamily: 'var(--font-heading)' }}>
              ลืมรหัสผ่าน?
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, marginBottom: 28, lineHeight: 1.6 }}>
              ใส่อีเมลที่ใช้สมัคร เราจะส่งรหัสเข้าระบบและลิงก์ตั้งรหัสผ่านใหม่ไปให้
            </p>

            {errorBox(error)}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label htmlFor="forgot-email" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: 600, letterSpacing: '0.5px', display: 'block', marginBottom: 6 }}>
                  อีเมล
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  placeholder="your@email.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  autoFocus
                  style={inp}
                />
              </div>

              <button
                type="submit"
                disabled={loading || !email.trim()}
                style={{
                  marginTop: 4,
                  backgroundColor: loading || !email.trim() ? 'rgba(201,168,76,0.4)' : GOLD,
                  color: '#000', border: 'none', borderRadius: 10,
                  padding: '14px', fontSize: 15, fontWeight: 700,
                  cursor: loading || !email.trim() ? 'not-allowed' : 'pointer',
                  transition: 'background-color 0.15s', fontFamily: 'inherit',
                }}
              >
                {loading ? 'กำลังส่ง...' : 'ส่งอีเมล'}
              </button>
            </form>
          </>
        ) : (
          /* Success state */
          <div style={{ textAlign: 'center' }}>
            {/* Animated envelope icon */}
            <div style={{
              width: 64, height: 64, borderRadius: '50%',
              backgroundColor: 'rgba(201,168,76,0.1)',
              border: '2px solid rgba(201,168,76,0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 20px',
              animation: 'popIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both',
            }}>
              <span style={{ fontSize: 28, lineHeight: 1 }}>✉</span>
            </div>
            <style>{`@keyframes popIn { from { opacity:0; transform:scale(0.7); } to { opacity:1; transform:scale(1); } }`}</style>

            <h2 style={{ color: 'white', fontWeight: 800, fontSize: 20, fontFamily: 'var(--font-heading)', marginBottom: 12 }}>
              ตรวจสอบอีเมลของคุณ
            </h2>

            <div style={{
              backgroundColor: 'rgba(76,186,127,0.06)',
              border: '1px solid rgba(76,186,127,0.2)',
              borderRadius: 12, padding: '16px 18px',
              marginBottom: 20, textAlign: 'left',
            }}>
              <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 1.7, margin: 0 }}>
                ถ้าอีเมลนี้มีในระบบ เราได้ส่งอีเมลให้แล้ว
                <br />
                ใส่รหัสจากอีเมลที่นี่เพื่อเข้าระบบ หรือกดลิงก์ในอีเมลเพื่อตั้งรหัสผ่านใหม่
                <br />
                กรุณาตรวจสอบ <strong style={{ color: 'rgba(255,255,255,0.9)' }}>inbox</strong> และ <strong style={{ color: 'rgba(255,255,255,0.9)' }}>spam folder</strong>
                <br />
                <span style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }}>รหัสและลิงก์จะหมดอายุใน 1 ชั่วโมง</span>
              </p>
            </div>

            <form onSubmit={handleCode} style={{ marginBottom: 12, textAlign: 'left' }}>
              <label htmlFor="email-code" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: 600, letterSpacing: '0.5px', display: 'block', marginBottom: 6 }}>
                รหัสจากอีเมล
              </label>
              <input
                id="email-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, MAX_CODE))}
                style={{ ...inp, fontSize: 22, letterSpacing: '6px', textAlign: 'center', marginBottom: 14 }}
              />
              {errorBox(error)}
              <button
                type="submit"
                disabled={checking || code.length < MIN_CODE}
                style={{
                  width: '100%', padding: '14px',
                  backgroundColor: checking || code.length < MIN_CODE ? 'rgba(201,168,76,0.4)' : GOLD,
                  color: '#000', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 700,
                  cursor: checking || code.length < MIN_CODE ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                }}
              >
                {checking ? 'กำลังเช็กรหัส...' : 'เข้าสู่ระบบ'}
              </button>
            </form>

            {/* Resend button with cooldown */}
            <button
              onClick={handleResend}
              disabled={cooldown > 0 || loading}
              style={{
                width: '100%', padding: '13px',
                backgroundColor: cooldown > 0 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)',
                border: `1px solid ${cooldown > 0 ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.12)'}`,
                borderRadius: 10,
                color: cooldown > 0 ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.6)',
                fontSize: 14, fontWeight: 600,
                cursor: cooldown > 0 ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit', transition: 'all 0.15s',
                marginBottom: 16,
              }}
            >
              {cooldown > 0
                ? `ส่งใหม่ได้ในอีก ${cooldown} วินาที`
                : loading ? 'กำลังส่ง...' : 'ส่งใหม่อีกครั้ง'}
            </button>
          </div>
        )}

        {/* Back link */}
        <div style={{ marginTop: submitted ? 0 : 24, textAlign: 'center' }}>
          <a
            href="/login"
            style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, textDecoration: 'none', display: 'inline-block', padding: 12 }}
          >
            &larr; กลับไปเข้าสู่ระบบ
          </a>
        </div>
      </div>
    </main>
  )
}
