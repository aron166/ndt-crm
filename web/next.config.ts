import type { NextConfig } from "next";

// Pages hidden from prod (code stays). To bring one back: delete its line here.
// Page routes only: /api/... never matches (patterns are anchored at the page path).
// /campaigns stays live: the /marketing tabs link into it.
export const HIDDEN_PAGES = ["/calls", "/drive", "/outreach", "/automations", "/enrichment"];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "prisma"],
  turbopack: {
    root: __dirname,
  },
  async redirects() {
    return HIDDEN_PAGES.flatMap((p) => [
      { source: p, destination: "/leads", permanent: false },
      { source: `${p}/:path*`, destination: "/leads", permanent: false },
    ]);
  },
};

export default nextConfig;
