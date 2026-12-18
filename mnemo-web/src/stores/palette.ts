import { create } from "zustand"

export type PaletteMode = "search" | "commands"

interface PaletteState {
  open: boolean
  mode: PaletteMode
  /** A tag the search starts filtered by. */
  tag: string | null
  setOpen: (open: boolean) => void
  toggle: () => void
  openIn: (mode: PaletteMode) => void
  openWithTag: (tag: string) => void
  setMode: (mode: PaletteMode) => void
}

// Triggers are not children of the overlay so the state lives in a store.
export const usePaletteStore = create<PaletteState>((set, get) => ({
  open: false,
  mode: "search",
  tag: null,
  setOpen: (open) => set(open ? { open, mode: "search", tag: null } : { open }),
  toggle: () => set(get().open ? { open: false } : { open: true, mode: "search", tag: null }),
  openIn: (mode) => {
    const { open, mode: current } = get()
    if (open && mode === "commands" && current === "commands") set({ open: false })
    else set({ open: true, mode, tag: null })
  },
  openWithTag: (tag) => set({ open: true, mode: "search", tag }),
  setMode: (mode) => set({ mode }),
}))
