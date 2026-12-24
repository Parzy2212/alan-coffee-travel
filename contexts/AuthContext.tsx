'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'

interface AuthContextType {
  session: Session | null
  user: User | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signUp: (email: string, password: string, fullName?: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
}

// With no internet, renewing an expired session is tried for up to 30 s before supabase-js answers
const SESSION_WAIT_MS = 4000

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true,
  signIn: async () => ({ error: null }),
  signUp: async () => ({ error: null }),
  signOut: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null
    let wait: ReturnType<typeof setTimeout> | undefined

    import('@/lib/supabase-auth').then(({ authClient, storedSession }) => {
      // Offline the till must open with the account it has: the database still checks every request, and once the
      // server answers, a refused session is removed and ends up here as null
      const known = (session: Session | null) => { clearTimeout(wait); setSession(session ?? storedSession()); setLoading(false) }
      wait = setTimeout(() => { if (storedSession()) known(null) }, SESSION_WAIT_MS)
      authClient.auth.getSession().then(({ data }) => known(data.session))

      const { data } = authClient.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') { clearTimeout(wait); setSession(null); setLoading(false) } else known(session)
      })
      sub = data.subscription
    })

    return () => { clearTimeout(wait); sub?.unsubscribe() }
  }, [])

  const signIn = async (email: string, password: string) => {
    const { authClient } = await import('@/lib/supabase-auth')
    const { data, error } = await authClient.auth.signInWithPassword({ email, password })
    if (!error && data.user) {
      try {
        await authClient.from('account_events').insert({
          user_id: data.user.id,
          event_type: 'login',
        })
      } catch { /* non-fatal */ }
    }
    return { error: error?.message ?? null }
  }

  const signUp = async (email: string, password: string, fullName?: string) => {
    const { authClient } = await import('@/lib/supabase-auth')
    const { error } = await authClient.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    })
    return { error: error?.message ?? null }
  }

  const signOut = async () => {
    const { authClient, endSession } = await import('@/lib/supabase-auth')
    const { data: { user: currentUser } } = await authClient.auth.getUser()
    if (currentUser) {
      try {
        await authClient.from('account_events').insert({
          user_id: currentUser.id,
          event_type: 'logout',
        })
      } catch { /* non-fatal */ }
    }
    await endSession()
    setSession(null)
  }

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
