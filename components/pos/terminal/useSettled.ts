'use client'

import { useState } from 'react'

// The value as it was when `open` began, and the latest one once it is over
export function useSettled<T>(value: T, open: boolean): T {
  const [kept, setKept] = useState(value)
  if (!open && kept !== value) setKept(value)
  return open ? kept : value
}
