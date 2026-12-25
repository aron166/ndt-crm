import type { NextConfig } from "next";

// Pages that no longer exist, and where their old address leads now. The first match wins: put a more
// specific one above its parent. Page routes only: /api/... never matches (patterns start at the page path).
export const REMOVED_PAGES: [from: string, to: string][] = [
  ["/calls", "/leads"],
  ["/drive", "/leads"],
  ["/outreach", "/leads"],
  ["/enrichment", "/leads"],
  ["/automations", "/leads"],
  ["/deals", "/work"],
  ["/rate-card", "/quotes"],
  ["/overview", "/reports/weekly"],
  ["/analytics/invoices", "/invoices"],
  ["/analytics", "/reports/weekly"],
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "prisma"],
  turbopack: {
    root: __dirname,
  },
  async redirects() {
    return REMOVED_PAGES.flatMap(([from, to]) => [
      { source: from, destination: to, permanent: false },
      { source: `${from}/:path*`, destination: to, permanent: false },
    ]);
  },
};

export default nextConfig;
