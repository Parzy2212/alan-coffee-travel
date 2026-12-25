// Sent with every page. next.config.ts applies them; middleware.ts sends them again, because on Cloudflare next-on-pages
// forgets the headers of next.config.ts on every route that goes through the middleware (/pos and /admin).
export const PAGE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  // no other site may show ours in a frame and trick somebody into pressing its buttons
  'Content-Security-Policy': "frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // browsers ignore it over plain http, so a till on a local address is not affected
  'Strict-Transport-Security': 'max-age=2592000',
}
