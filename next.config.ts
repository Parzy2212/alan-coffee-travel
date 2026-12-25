import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  // Here and not in public/_headers: Cloudflare applies that file to static files only, not to pages made on request.
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      // our own receipt preview is a frame, so 'self' and not 'none'
      { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // browsers ignore it over plain http, so a till on a local address is not affected
      { key: 'Strict-Transport-Security', value: 'max-age=2592000' },
    ],
  }],
};

export default nextConfig;
