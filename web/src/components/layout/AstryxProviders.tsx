"use client";

import { createContext, useCallback, useContext, useState } from "react";
import NextLink from "next/link";
import { Theme as AxTheme } from "@astryxdesign/core/theme";
import { LinkProvider } from "@astryxdesign/core/Link";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { DEFAULT_THEME, THEME_COOKIE, type Theme } from "@/lib/theme";

const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({ theme: DEFAULT_THEME, toggle: () => {} });
/** The theme on screen, and the switch. */
export const useTheme = () => useContext(ThemeContext);

/** The choice the server read from the cookie, handed down by the root layout so the first paint is already right. */
const Seed = createContext<Theme>(DEFAULT_THEME);
export const ThemeSeed = Seed.Provider;

// Astryx components are client components; this is the one client boundary they need.
export function AstryxProviders({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState(useContext(Seed));
  const toggle = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setTheme(next);
  }, [theme]);
  return (
    <InternationalizationProvider locale="en">
      <AxTheme theme={neutralTheme} mode={theme}>
        <ThemeContext.Provider value={{ theme, toggle }}>
          <LinkProvider component={NextLink}>{children}</LinkProvider>
        </ThemeContext.Provider>
      </AxTheme>
    </InternationalizationProvider>
  );
}
