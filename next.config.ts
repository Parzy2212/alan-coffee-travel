import type { NextConfig } from "next";
import { PAGE_HEADERS } from "./lib/page-headers";
import { GUIDES_OPEN } from "./lib/guides-open";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  // Old links and search results lead to the homepage. Temporary, so browsers and Google forget it when the pages open again.
  redirects: async () => GUIDES_OPEN ? [] : ['/guides', '/guides/:path*', '/become-a-guide'].map(source => ({ source, destination: '/', permanent: false })),
  // Here and not in public/_headers: Cloudflare applies that file to static files only, not to pages made on request.
  headers: async () => [{
    source: '/:path*',
    headers: Object.entries(PAGE_HEADERS).map(([key, value]) => ({ key, value })),
  }],
};

export default nextConfig;
