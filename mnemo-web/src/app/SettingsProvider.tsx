import { type ReactNode, useEffect, useState } from "react"

import { fetchAppSettings } from "@/api/settings"
import { DEFAULT_LANGUAGE, useI18nStore } from "@/i18n/store"
import { resolveThemePreference } from "@/lib/themes"
import { fetchNav } from "@/nav/api"
import { useNavStore } from "@/nav/store"
import { useSettingsStore } from "@/settings/store"
import { syncAccent } from "@/stores/accent"
import { resolveMotionPreference, useMotionStore } from "@/stores/motion"
import { useThemeStore } from "@/stores/theme"

// Hydrates the theme, language and nav before first paint. Nothing flashes or pops in.
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    let unsyncAccent: (() => void) | undefined

    async function hydrate(): Promise<void> {
      // The first-run gate and the display name need the settings snapshot before first paint.
      const [settings, nav] = await Promise.all([
        fetchAppSettings().catch(() => null),
        fetchNav().catch(() => []),
        useSettingsStore.getState().load(),
      ])
      if (cancelled) return

      useNavStore.getState().setCategories(nav)

      // resolveThemePreference maps a retired theme to its replacement rather than resetting the user.
      useThemeStore.getState().hydrate(resolveThemePreference(settings?.theme))

      // Reads the snapshot the store already loaded rather than making a second request.
      const motion = useSettingsStore.getState().values["App.ReduceMotion"]
      useMotionStore.getState().hydrate(resolveMotionPreference(typeof motion === "string" ? motion : null))

      // The index.html hint covers the moment before this runs.
      unsyncAccent = syncAccent()

      const language = settings?.language ?? DEFAULT_LANGUAGE
      await useI18nStore.getState().load(language)
      if (cancelled) return

      setReady(true)
    }

    void hydrate()
    return () => {
      cancelled = true
      unsyncAccent?.()
    }
  }, [])

  if (!ready) return null
  return <>{children}</>
}
