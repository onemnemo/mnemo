import { create } from "zustand"

import type { ChangelogRelease } from "./changelog"
import type { Highlight } from "./highlights"

export type WhatsNewSurface =
  | {
      kind: "update"
      version: string
      highlights: readonly Highlight[]
      notes: ChangelogRelease | null
      // The preview must leave no trace of having been seen.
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

export function openReleaseNotes(): void {
  useWhatsNewStore.getState().open({ kind: "notes" })
}
