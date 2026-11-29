import { create } from "zustand"

import { putTheme } from "@/api/settings"
import { swapQuietly } from "@/lib/swap-quietly"
import {
  DEFAULT_THEME,
  themeFor,
  watchSystemTheme,
  type ThemeId,
  type ThemePreference,
} from "@/lib/themes"

// The backend setting is the source of truth. localStorage is only a first-paint cache so the default theme does not flash.
const PAINT_HINT_KEY = "mnemo.theme"

function applyTheme(theme: ThemeId, preference: ThemePreference): void {
  swapQuietly(() => document.documentElement.setAttribute("data-theme", theme))
  try {
    // Stores the preference so a change made while the app was closed shows on launch.
    localStorage.setItem(PAINT_HINT_KEY, preference)
  } catch {
    // Non-fatal so the theme still applies for this session.
  }
}

interface ThemeState {
  preference: ThemePreference
  theme: ThemeId
  // Applies without writing back. Used at startup.
  hydrate: (preference: ThemePreference) => void
  setPreference: (preference: ThemePreference) => void
}

export const useThemeStore = create<ThemeState>((set) => ({
  preference: DEFAULT_THEME,
  theme: DEFAULT_THEME,
  hydrate: (preference) => {
    const theme = themeFor(preference)
    applyTheme(theme, preference)
    set({ preference, theme })
  },
  setPreference: (preference) => {
    const theme = themeFor(preference)
    applyTheme(theme, preference)
    set({ preference, theme })
    // Not awaited since the DOM already shows the change.
    void putTheme(preference)
  },
}))

// Only follows the OS while the preference is system so an explicit choice is not overridden.
watchSystemTheme((theme) => {
  const state = useThemeStore.getState()
  if (state.preference !== "system" || state.theme === theme) return
  applyTheme(theme, "system")
  useThemeStore.setState({ theme })
})
