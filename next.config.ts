import type { NextConfig } from "next";
import { PAGE_HEADERS } from "./lib/page-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  // Here and not in public/_headers: Cloudflare applies that file to static files only, not to pages made on request.
  headers: async () => [{
    source: '/:path*',
    headers: Object.entries(PAGE_HEADERS).map(([key, value]) => ({ key, value })),
  }],
};

export default nextConfig;
