import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { JetBrains_Mono, Urbanist } from "next/font/google";
import "./globals.css";
import { Insights } from "@/components/Insights";
import { ThemeSeed } from "@/components/layout/AstryxProviders";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";

// One face for words and numerals: round, confident, and its light weights carry the large numbers.
const urbanist = Urbanist({
  variable: "--font-sans",
  subsets: ["latin", "latin-ext"], // ő and ű live in latin-ext
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

// viewport-fit=cover so env(safe-area-inset-*) is non-zero on notched phones
// (the review page's fixed action bar pads itself with it).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  // A page gives only its own name: "Companies", or the name of the customer.
  title: { default: "Helm CRM", template: "%s: Helm CRM" },
  description: "Helm CRM: customers, offers and work in one place",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${urbanist.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="h-full">
        <ThemeSeed value={theme}>{children}</ThemeSeed>
        {/* Field RUM — see components/Insights.tsx. Needs Speed Insights enabled
            on the Vercel project (Áron) before it reports anything. */}
        <Insights />
      </body>
    </html>
  );
}
