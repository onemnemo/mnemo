import { swapQuietly } from "@/lib/swap-quietly"
import { resolveAccent, DEFAULT_ACCENT, type AccentId } from "@/lib/accents"
import { useSettingsStore } from "@/settings/store"

// The settings store is the source of truth. The default removes data-accent so tokens.css decides.
export const ACCENT_SETTING_KEY = "Appearance.Accent"

// Read by the inline script in index.html before first paint.
const PAINT_HINT_KEY = "mnemo.accent"

export function applyAccent(accent: AccentId): void {
  const root = document.documentElement
  swapQuietly(() => {
    if (accent === DEFAULT_ACCENT) root.removeAttribute("data-accent")
    else root.setAttribute("data-accent", accent)
  })

  try {
    if (accent === DEFAULT_ACCENT) localStorage.removeItem(PAINT_HINT_KEY)
    else localStorage.setItem(PAINT_HINT_KEY, accent)
  } catch {
    // Non-fatal so the accent still applies for this session.
  }
}

// Also runs when the store rolls back a failed write.
export function syncAccent(): () => void {
  const read = (values: Record<string, unknown>) => resolveAccent(values[ACCENT_SETTING_KEY])
  applyAccent(read(useSettingsStore.getState().values))
  return useSettingsStore.subscribe((state, previous) => {
    const next = read(state.values)
    if (next !== read(previous.values)) applyAccent(next)
  })
}
