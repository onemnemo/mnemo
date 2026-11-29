// Existing installs still store retired ids. They are mapped on read.

export type ThemeId = "light" | "dark"

export type ThemePreference = ThemeId | "system"

export type ThemeAppearance = "light" | "dark"

// Copied as literals from styles/tokens.css since every theme is previewed at once.
export interface ThemeSurfaces {
  frame: string
  canvas: string
  ink: string
  line: string
}

export interface ThemeInfo {
  id: ThemeId
  appearance: ThemeAppearance
  surfaces: ThemeSurfaces
}

export const THEMES: readonly ThemeInfo[] = [
  {
    id: "light",
    appearance: "light",
    surfaces: {
      frame: "oklch(0.975 0 0)",
      canvas: "oklch(1 0 0)",
      ink: "oklch(0.24 0 0)",
      line: "oklch(0.25 0 0 / 0.1)",
    },
  },
  {
    id: "dark",
    appearance: "dark",
    surfaces: {
      frame: "oklch(0.2351 0 0)",
      canvas: "oklch(0.209 0 0)",
      ink: "oklch(0.94 0 0)",
      line: "oklch(1 0 0 / 0.095)",
    },
  },
]

export const DEFAULT_THEME: ThemeId = "dark"

const THEME_IDS = new Set<string>(THEMES.map((t) => t.id))

// Keys are lowercase because normalizeThemeValue lowercases its input.
const RETIRED: Record<string, ThemeId> = {
  dawn: "light",
  noon: "light",
  dusk: "dark",
  ember: "dark",
  "new-dark": "dark",
}

// Older installs stored TitleCase ids.
function normalizeThemeValue(value: string | null | undefined): string | undefined {
  return value?.trim().toLowerCase()
}

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return value != null && THEME_IDS.has(value)
}

// A data-theme with no styles would leave the window unreadable.
export function resolveThemeId(value: string | null | undefined): ThemeId {
  const normalized = normalizeThemeValue(value)
  if (isThemeId(normalized)) return normalized
  if (normalized != null && normalized in RETIRED) return RETIRED[normalized]
  return DEFAULT_THEME
}

export function resolveThemePreference(value: string | null | undefined): ThemePreference {
  return normalizeThemeValue(value) === "system" ? "system" : resolveThemeId(value)
}

const DARK_QUERY = "(prefers-color-scheme: dark)"

function darkQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  return window.matchMedia(DARK_QUERY)
}

export function systemTheme(): ThemeId {
  return darkQuery()?.matches ? "dark" : "light"
}

export function watchSystemTheme(onChange: (theme: ThemeId) => void): () => void {
  const query = darkQuery()
  if (!query) return () => {}
  const listener = (event: MediaQueryListEvent) => onChange(event.matches ? "dark" : "light")
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

export function themeFor(preference: ThemePreference): ThemeId {
  return preference === "system" ? systemTheme() : preference
}
