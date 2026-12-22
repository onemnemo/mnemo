import { create } from "zustand"

import { putLanguage } from "@/api/settings"
import { fetchBundle } from "@/i18n/api"
import type { TranslationBundle } from "@/i18n/types"

export const DEFAULT_LANGUAGE = "en"

interface I18nState {
  language: string
  bundle: TranslationBundle
  ready: boolean
  // Loads without changing the persisted preference.
  load: (code: string) => Promise<void>
  setLanguage: (code: string) => Promise<void>
}

// Browsers pick fonts, voices and hyphenation by it.
function markDocument(code: string): void {
  if (typeof document !== "undefined") document.documentElement.lang = code
}

async function applyBundle(set: (partial: Partial<I18nState>) => void, code: string): Promise<void> {
  try {
    const bundle = await fetchBundle(code)
    set({ language: code, bundle, ready: true })
    markDocument(code)
  } catch {
    // A failed load leaves the bundle empty so keys show as they are.
    set({ language: code, ready: true })
    markDocument(code)
  }
}

export const useI18nStore = create<I18nState>((set) => ({
  language: DEFAULT_LANGUAGE,
  bundle: {},
  ready: false,
  load: (code) => applyBundle(set, code),
  setLanguage: async (code) => {
    await applyBundle(set, code)
    // Persist after the switch so the UI updates at once. The desktop app reads App.Language.
    void putLanguage(code)
  },
}))
