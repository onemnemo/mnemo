import { create } from "zustand"

/** What the palette shows: a search, or the list of commands. */
export type PaletteMode = "search" | "commands"

interface PaletteState {
  open: boolean
  /** The mode the palette was last asked for, kept in step with the one on screen. */
  mode: PaletteMode
  setOpen: (open: boolean) => void
  toggle: () => void
  /** Opens in a mode. Asking for commands while they are already showing closes it. */
  openIn: (mode: PaletteMode) => void
  setMode: (mode: PaletteMode) => void
}

/**
 * The global search overlay's open state.
 *
 * A store rather than shell state because three different things open it: the
 * sidebar search row, the global.search and global.commands keybinds, and eventually rows
 * inside other overlays. None of them are children of the component that renders it.
 */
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
