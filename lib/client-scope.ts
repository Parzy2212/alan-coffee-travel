// Rate-limit bucket: Cloudflare's CF-Connecting-IP only (clients can't set it behind
// Cloudflare; X-Forwarded-For can be forged). IPv6 is keyed on its /64.
// Vercel doesn't strip a client-sent CF-Connecting-IP, so there everyone shares one bucket.
export function clientScope(request: Request): string {
  if (process.env.VERCEL) return 'vercel'
  const ip = (request.headers.get('cf-connecting-ip') ?? '').trim().toLowerCase()
  if (!ip) return 'local'
  if (!ip.includes(':')) return ip.slice(0, 100)
  const [head, tail = ''] = ip.split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h
  return `${full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':')}::/64`.slice(0, 100)
}
