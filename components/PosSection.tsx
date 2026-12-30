import type { Metadata } from 'next'
import type { ReactNode } from 'react'

// Layout of every POS route (lib/pos-routes.ts): its own name, icon and installable app, and not listed by
// search engines. manifest.json keeps its old name and content, so POS apps already installed stay the POS.
export const metadata: Metadata = {
  title: { default: 'Alan Cafe OS', template: '%s' },
  manifest: '/manifest.json',
  icons: { icon: { url: '/favicon.ico?v=3', sizes: '48x48' }, apple: [{ url: '/icons/icon-152x152.png?v=2' }, { url: '/icons/icon-192x192.png?v=2', sizes: '192x192' }] },
  other: { 'apple-mobile-web-app-title': 'Alan Cafe OS' },
  alternates: { canonical: null },
  robots: { index: false, follow: false },
}

export default function PosSection({ children }: { children: ReactNode }) {
  return children
}
