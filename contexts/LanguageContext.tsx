'use client'
import { createContext, useCallback, useContext, useMemo, useState, useEffect, type ReactNode } from 'react'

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
  const [lang, setLangState] = useState<Lang>('en')

  useEffect(() => {
    try {
      const saved = localStorage.getItem('alan_lang') as Lang | null
      if (saved && ['en', 'lo', 'th'].includes(saved)) {
        setLangState(saved)
        showLang(saved)
      } else {
        showLang('en')
      }
    } catch { /* iOS Safari private mode */ }
  }, [])

  const setLang = useCallback((l: Lang) => {
    setLangState(l)
    showLang(l)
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
