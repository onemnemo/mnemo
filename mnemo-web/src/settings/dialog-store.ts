import { create } from "zustand"

interface SettingsDialogState {
  open: boolean
  page: string
  openSettings: (page?: string) => void
  setPage: (page: string) => void
  close: () => void
}

export const DEFAULT_SETTINGS_PAGE = "General"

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

/** Null for a bare settings hash and undefined for any other hash. */
export function settingsPageOfHash(hash: string): string | null | undefined {
  const segments = hash.replace(/^#\/?/, "").split("/").filter(Boolean)
  if (segments[0] !== "settings") return undefined
  return segments[1] ?? null
}
