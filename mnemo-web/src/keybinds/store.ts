import { create } from "zustand"

import { formatChord } from "./chord"
import type { Keybind } from "./types"

interface KeybindState {
  keybinds: Keybind[]
  byAction: Record<string, Keybind>
  setKeybinds: (keybinds: Keybind[]) => void
}

export const useKeybindStore = create<KeybindState>((set) => ({
  keybinds: [],
  byAction: {},
  setKeybinds: (keybinds) =>
    set({
      keybinds,
      byAction: Object.fromEntries(keybinds.map((k) => [k.actionId, k])),
    }),
}))

export function firstChord(keybind: Keybind | undefined): string | undefined {
  const binding = keybind?.bindings.find((b) => b.kind === "Chord" && b.chord)
  return binding?.chord ?? undefined
}

export function useShortcutLabel(actionId: string): string | null {
  const keybind = useKeybindStore((s) => s.byAction[actionId])
  const chord = firstChord(keybind)
  return chord ? formatChord(chord) : null
}

// One cap per key because a joined label cannot be split back apart.
export function useShortcutChord(actionId: string): string | null {
  const keybind = useKeybindStore((s) => s.byAction[actionId])
  return firstChord(keybind) ?? null
}
