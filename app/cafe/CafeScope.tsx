'use client'

import { useUnsavedGuard } from '@/lib/unsaved'
import './cafe.css'

export function CafeScope({ children }: { children: React.ReactNode }) {
  useUnsavedGuard()
  return <div className="cafe-scope">{children}</div>
}
