'use client'

import { useLayoutEffect, useRef, useState } from 'react'

interface MoneyInputProps {
  value: string | number
  onChange: (rawDigits: string) => void
  style?: React.CSSProperties
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  ariaLabel?: string
}

export function MoneyInput({ value, onChange, style, placeholder, disabled, autoFocus, ariaLabel }: MoneyInputProps) {
  const parseNum = (v: string | number) => {
    const n = typeof v === 'number' ? v : parseInt(String(v).replace(/[^0-9]/g, ''), 10)
    return isNaN(n) || n <= 0 ? 0 : n
  }

  const [isFocused, setIsFocused] = useState(false)
  // raw is only used while the field is focused; otherwise display derives from value prop directly
  const [raw, setRaw] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const justEntered = useRef(false)

  // Entering the field swaps "30,000" for "30000", and that swap drops the selection. Select again before the browser
  // takes another key: on a timer, a slow device put the new amount after the old one (30000 -> 3000018000).
  useLayoutEffect(() => { if (isFocused) input.current?.select() }, [isFocused])

  // When not focused: always reflect the current value prop (handles async-loaded parent state)
  // When focused: show raw digits the user is typing
  const numVal = parseNum(value)
  const display = isFocused
    ? raw
    : numVal > 0 ? numVal.toLocaleString('en-US') : ''

  function handleFocus() {
    // Seed raw from the current prop value so editing starts from the right number
    setRaw(numVal > 0 ? String(numVal) : '')
    setIsFocused(true)
    justEntered.current = true
  }

  // the tap that enters the field also puts the cursor where the finger was; the next tap may place it
  function handleClick() {
    if (justEntered.current) input.current?.select()
    justEntered.current = false
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    // Only allow digits — no parent update during typing, so no re-render/focus-loss
    const digits = e.target.value.replace(/[^0-9]/g, '')
    justEntered.current = false
    setRaw(digits)
  }

  function handleBlur() {
    setIsFocused(false)
    const n = parseNum(raw)
    const digits = n > 0 ? String(n) : ''
    setRaw(digits)
    onChange(digits)
  }

  return (
    <input
      ref={input}
      type="text"
      inputMode="numeric"
      value={display}
      onChange={handleChange}
      onFocus={handleFocus}
      onClick={handleClick}
      onBlur={handleBlur}
      style={style}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      autoFocus={autoFocus}
    />
  )
}
