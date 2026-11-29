import { create } from "zustand"

export type PaletteMode = "search" | "commands"

interface PaletteState {
  open: boolean
  mode: PaletteMode
  setOpen: (open: boolean) => void
  toggle: () => void
  openIn: (mode: PaletteMode) => void
  setMode: (mode: PaletteMode) => void
}

// Triggers are not children of the overlay so the state lives in a store.
export const usePaletteStore = create<PaletteState>((set, get) => ({
  open: false,
  mode: "search",
  setOpen: (open) => set(open ? { open, mode: "search" } : { open }),
  toggle: () => set(get().open ? { open: false } : { open: true, mode: "search" }),
  openIn: (mode) => {
    const { open, mode: current } = get()
    if (open && mode === "commands" && current === "commands") set({ open: false })
    else set({ open: true, mode })
  },
  setMode: (mode) => set({ mode }),
}))
