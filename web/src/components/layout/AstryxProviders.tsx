"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { flushSync } from "react-dom";
import NextLink from "next/link";
import { Theme as AxTheme } from "@astryxdesign/core/theme";
import { LinkProvider } from "@astryxdesign/core/Link";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { DEFAULT_THEME, THEME_COOKIE, type Theme } from "@/lib/theme";

type Point = { clientX: number; clientY: number };
const ThemeContext = createContext<{ theme: Theme; toggle: (at?: Point) => void }>({ theme: DEFAULT_THEME, toggle: () => {} });
/** The theme on screen, and the switch. */
export const useTheme = () => useContext(ThemeContext);

/** The choice the server read from the cookie, handed down by the root layout so the first paint is already right. */
const Seed = createContext<Theme>(DEFAULT_THEME);
export const ThemeSeed = Seed.Provider;

// Astryx components are client components; this is the one client boundary they need.
export function AstryxProviders({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState(useContext(Seed));
  const toggle = useCallback((at?: Point) => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return setTheme(next);
    // The new theme opens like an iris from the button that was pressed.
    const x = at?.clientX ?? 0, y = at?.clientY ?? 0, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.toggleAttribute("data-theme-turning", true); // no colour fades of their own under the iris
    const turn = document.startViewTransition(() => flushSync(() => setTheme(next)));
    turn.finished.finally(() => root.toggleAttribute("data-theme-turning", false));
    turn.ready
      .then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 480, easing: "cubic-bezier(0.32, 0.72, 0, 1)", pseudoElement: "::view-transition-new(root)" }))
      .catch(() => {}); // skipped by a second press or a hidden tab: the theme is set all the same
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
