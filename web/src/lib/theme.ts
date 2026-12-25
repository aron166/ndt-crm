// Light or dark, kept in a cookie: the server renders it into the first byte of <html>, so there is no flash, and it
// works on the login page too. Each device keeps its own choice.
export type Theme = "dark" | "light";
export const THEME_COOKIE = "helm-theme";
export const DEFAULT_THEME: Theme = "light";

export const parseTheme = (value: string | undefined | null): Theme => (value === "dark" || value === "light" ? value : DEFAULT_THEME);
