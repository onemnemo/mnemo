import { useMemo } from "react"

import { matchesEvent, parseChord, type ParsedChord } from "./chord"
import { useKeybindStore } from "./store"
import type { Keybind } from "./types"

export interface LocalActionHit {
  actionId: string
  // Lets a gesture know which key keeps it open.
  chord: string
}

export type LocalActionMatcher = (event: KeyboardEvent) => LocalActionHit | null

// Local actions are not dispatched centrally so the focused surface maps them.
export function useLocalActions(namespace: string): LocalActionMatcher {
  const keybinds = useKeybindStore((s) => s.keybinds)
  return useMemo(() => localMatcher(keybinds, namespace), [keybinds, namespace])
}

// Chords are parsed once here. Every keydown would repeat the work.
export function localMatcher(keybinds: readonly Keybind[], namespace: string): LocalActionMatcher {
  const bound = keybinds
    .filter((k) => k.namespace === namespace && k.scope === "Local" && k.enabled)
    .map((k) => ({ actionId: k.actionId, chords: chordsOf(k) }))

  return (event: KeyboardEvent) => {
    for (const action of bound) {
      for (const chord of action.chords) {
        if (matchesEvent(chord.parsed, event)) {
          return { actionId: action.actionId, chord: chord.canonical }
        }
      }
    }
    return null
  }
}

function chordsOf(keybind: Keybind): { canonical: string; parsed: ParsedChord }[] {
  return keybind.bindings
    .filter((binding) => binding.kind === "Chord" && binding.chord)
    .map((binding) => ({ canonical: binding.chord as string, parsed: parseChord(binding.chord as string) }))
}
