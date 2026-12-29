'use client'
import { useEffect, useState } from 'react'
import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { isPublicPath } from '@/lib/site-stats'

const ID = 'G-CM6TTHL7CZ'

// Google is sent the full address of the page and of the page before it, and staff addresses carry invitation and
// clock-in codes. So its script starts on a public page only, and once it has been on a page that is not public it
// stays off until the next page load: it remembers that address and would name it as the page before.
let off = false

const isOurPrivatePage = (address: string) => {
  const { origin, pathname } = new URL(address)
  return origin === location.origin && !isPublicPath(pathname)
}

export default function Analytics() {
  const pathname = usePathname()
  const [on, setOn] = useState(false)

  useEffect(() => {
    if (isOurPrivatePage(location.href)) { off ||= on; return }
    if (on || (document.referrer && isOurPrivatePage(document.referrer))) return
    // Google's own off switch. It is asked before each send, which can be earlier than this effect runs for a new page.
    Object.defineProperty(window, `ga-disable-${ID}`, { configurable: true, get: () => (off ||= isOurPrivatePage(location.href)) })
    setOn(true)
  }, [pathname, on])

  if (!on) return null
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${ID}`} strategy="lazyOnload" />
      <Script id="google-analytics" strategy="lazyOnload">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${ID}');
        `}
      </Script>
    </>
  )
}
