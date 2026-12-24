import type { Metadata } from 'next'
import type { ReactNode } from 'react'

// Layout of the parts that are for staff and account holders: search engines may open them but not list them.
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default function PrivateSection({ children }: { children: ReactNode }) {
  return children
}
