import { create } from "zustand"

import type { ChangelogRelease } from "./changelog"
import type { Highlight } from "./highlights"

/** What the host has open. There is never more than one. */
export type WhatsNewSurface =
  | {
      kind: "update"
      version: string
      highlights: readonly Highlight[]
      notes: ChangelogRelease | null
      /** The preview opens the same dialog and must leave no trace of having been seen. */
      record: boolean
    }
  | { kind: "notes" }

interface WhatsNewState {
  surface: WhatsNewSurface | null
  open: (surface: WhatsNewSurface) => void
  close: () => void
}

export const useWhatsNewStore = create<WhatsNewState>((set) => ({
  surface: null,
  open: (surface) => set({ surface }),
  close: () => set({ surface: null }),
}))

/** Opens the release notes for the installed version, as Settings does. */
export function openReleaseNotes(): void {
  useWhatsNewStore.getState().open({ kind: "notes" })
}
