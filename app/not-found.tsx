import type { Metadata } from 'next'
import NotFoundPage from '@/components/site/NotFoundPage'

export const metadata: Metadata = {
  title: '404 — Page Not Found',
  alternates: { canonical: null },
}

export default function NotFound() {
  return <NotFoundPage />
}
