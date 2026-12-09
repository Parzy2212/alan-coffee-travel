// Where a signed-in user lands when no page asked for them (pre-opening list item 9): an account
// that is only a cashier works the till (/pos), not the back office. Any other role, no rows, or a
// failed lookup keeps the old landing page /cafe. The 8 s limit covers the request itself, not a
// session-token refresh that supabase-js may run before it.
export async function homePathFor(userId: string): Promise<'/pos' | '/cafe'> {
  try {
    const { authClient } = await import('@/lib/supabase-auth')
    const { data, error } = await authClient
      .from('shop_users')
      .select('role')
      .eq('user_id', userId)
      .eq('active', true)
      .abortSignal(AbortSignal.timeout(8000))
    if (error) throw new Error(error.message)
    const roles = (data ?? []) as { role: string }[]
    return roles.length > 0 && roles.every(r => r.role === 'cashier') ? '/pos' : '/cafe'
  } catch (e) {
    console.error('[home-path] shop role lookup failed, going to /cafe:', e)
    return '/cafe'
  }
}
