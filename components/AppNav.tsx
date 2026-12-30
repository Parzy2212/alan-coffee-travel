'use client'

import type { ComponentProps } from 'react'
import { PLACES, cafeTabOf, locate, placeHref } from '@/lib/app-nav'
import { useSoloMode } from '@/lib/solo-mode'
import { Icon } from '@/components/pos/look/icons'
import css from './back-office.module.css'

/** a link of the back office. Inside /cafe (onTab) a tab opens without loading the page again, so typed text stays */
export function NavLink({ href, onTab, ...rest }: ComponentProps<'a'> & { href: string; onTab?: (tab: string) => void }) {
  const tab = onTab ? cafeTabOf(href) : null
  return (
    <a
      {...rest}
      href={href}
      data-in-page={tab ? '' : undefined}
      onClick={e => {
        if (!tab || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        onTab?.(tab)
      }}
    />
  )
}

export function PlaceLinks({ solo, address, onTab }: { solo: boolean; address?: string; onTab?: (tab: string) => void }) {
  const here = address === undefined ? null : locate(address, solo).place
  return PLACES.map(place => {
    const href = placeHref(place, solo)
    return (
      <NavLink key={place.label} href={href} onTab={onTab} aria-current={place !== here ? undefined : href === address ? 'page' : 'true'}>
        <Icon name={place.icon} />
        {place.label}
      </NavLink>
    )
  })
}

/** ☰ of the till, classic look */
export function AppNav() {
  const { solo } = useSoloMode()
  return <nav aria-label="เมนูหลัก" className={css.classic}><PlaceLinks solo={solo} /></nav>
}
