'use client'
import { createContext, useCallback, useContext, useMemo, useState, useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { THAI_FIRST } from '@/lib/thai-first'

export type Lang = 'en' | 'lo' | 'th'

interface LanguageContextType {
  lang: Lang
  setLang: (lang: Lang) => void
}

const LanguageContext = createContext<LanguageContextType>({
  lang: 'en',
  setLang: () => {},
})

// data-lang picks the fonts; lang tells browsers, screen readers and translators what the text is
function showLang(l: Lang) {
  document.documentElement.setAttribute('data-lang', l)
  document.documentElement.lang = l
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  // undefined = this device was not asked yet, null = nobody chose on it
  const [chosen, setChosen] = useState<Lang | null>()
  const thaiFirst = THAI_FIRST.test(usePathname() ?? '')
  const lang = chosen ?? (thaiFirst ? 'th' : 'en')

  useEffect(() => {
    let saved: string | null = null
    try { saved = localStorage.getItem('alan_lang') } catch { /* iOS Safari private mode */ }
    setChosen(saved === 'en' || saved === 'lo' || saved === 'th' ? saved : null)
  }, [])

  useEffect(() => { if (chosen !== undefined) showLang(lang) }, [chosen, lang])

  const setLang = useCallback((l: Lang) => {
    setChosen(l)
    try { localStorage.setItem('alan_lang', l) } catch { /* iOS Safari private mode */ }
  }, [])

  const contextValue = useMemo(() => ({ lang, setLang }), [lang, setLang])

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLang() {
  return useContext(LanguageContext)
}
