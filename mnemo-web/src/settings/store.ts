import { create } from "zustand"

import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { fetchNav } from "@/nav/api"
import { useNavStore } from "@/nav/store"
import { toast } from "@/stores/toast"

import { fetchSettingValues, putSettingValue } from "./api"
import type { SettingValue } from "./types"

/** Loaded once as a snapshot since one request across the process boundary beats one per row. */
interface SettingsState {
  values: Record<string, SettingValue>
  /** Secret values never arrive. Only a stored flag does. */
  secrets: Record<string, boolean>
  loaded: boolean
  failed: boolean

  load: () => Promise<void>
  setValue: (key: string, value: SettingValue) => Promise<void>
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  values: {},
  secrets: {},
  loaded: false,
  failed: false,

  load: async () => {
    try {
      const snapshot = await fetchSettingValues()
      set({ values: snapshot.values, secrets: snapshot.secrets, loaded: true, failed: false })
    } catch {
      // Render the schema defaults rather than blocking the page.
      set({ loaded: true, failed: true })
    }
  },

  setValue: async (key, value) => {
    const previous = get().values[key]
    const isSecret = key in get().secrets

    set((s) => ({
      values: isSecret ? s.values : { ...s.values, [key]: value },
      secrets: isSecret ? { ...s.secrets, [key]: typeof value === "string" && value.length > 0 } : s.secrets,
    }))

    try {
      await putSettingValue(key, value)
      // Any setting can gate a nav item server-side. The sidebar rereads the nav after every write.
      void fetchNav()
        .then((nav) => useNavStore.getState().setCategories(nav))
        .catch(() => {})
    } catch {
      set((s) => {
        // A newer write to the same key owns the value so a failure leaves it alone.
        if (s.values[key] !== value) return s
        const values = { ...s.values }
        if (previous === undefined) delete values[key]
        else values[key] = previous
        return { values }
      })

      const t = createTranslate(useI18nStore.getState().bundle)
      toast.warning(t("Common", "Error"))
    }
  },
}))

/** Without this a literal fallback such as "" would type the value as that literal. An empty array would read as never[]. */
type Widen<T> = T extends string
  ? string
  : T extends boolean
    ? boolean
    : T extends readonly string[]
      ? readonly string[]
      : T

export function useSettingValue<T extends SettingValue>(key: string, fallback: T): Widen<T> {
  return useSettingsStore((s) => (s.values[key] as Widen<T> | undefined) ?? (fallback as Widen<T>))
}

export function useSecretIsSet(key: string): boolean {
  return useSettingsStore((s) => s.secrets[key] ?? false)
}

export function getSettingValue<T extends SettingValue>(key: string, fallback: T): Widen<T> {
  return (useSettingsStore.getState().values[key] as Widen<T> | undefined) ?? (fallback as Widen<T>)
}
