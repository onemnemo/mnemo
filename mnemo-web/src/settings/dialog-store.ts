import { create } from "zustand"

interface SettingsDialogState {
  open: boolean
  /** The category id the dialog shows, spelled the way the schema spells it. */
  page: string
  openSettings: (page?: string) => void
  setPage: (page: string) => void
  close: () => void
}

export const DEFAULT_SETTINGS_PAGE = "General"

/** Whether the settings dialog is up and which page it is on, for anything that wants to open it. */
export const useSettingsDialog = create<SettingsDialogState>((set) => ({
  open: false,
  page: DEFAULT_SETTINGS_PAGE,
  openSettings: (page) => set((s) => ({ open: true, page: page ?? (s.open ? s.page : DEFAULT_SETTINGS_PAGE) })),
  setPage: (page) => set({ page }),
  close: () => set({ open: false }),
}))

export function openSettings(page?: string): void {
  useSettingsDialog.getState().openSettings(page)
}

/** The page a settings hash names ("#/settings/keyboard" gives "keyboard"), null for a bare settings hash, undefined for any other hash. */
export function settingsPageOfHash(hash: string): string | null | undefined {
  const segments = hash.replace(/^#\/?/, "").split("/").filter(Boolean)
  if (segments[0] !== "settings") return undefined
  return segments[1] ?? null
}
