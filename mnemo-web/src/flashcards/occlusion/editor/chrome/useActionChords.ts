import { useCallback } from "react"

import { formatChord } from "@/keybinds/chord"
import { firstChord, useKeybindStore } from "@/keybinds/store"

import { ACTION_NAMESPACE, type EditorAction } from "../keys"

export interface ActionChords {
  hint: (action: EditorAction) => string | undefined
  chord: (action: EditorAction) => string | null
}

export function useActionChords(): ActionChords {
  const byAction = useKeybindStore((state) => state.byAction)
  const chord = useCallback(
    (action: EditorAction) => firstChord(byAction[`${ACTION_NAMESPACE}.${action}`]) ?? null,
    [byAction],
  )
  const hint = useCallback(
    (action: EditorAction) => {
      const canonical = chord(action)
      return canonical ? formatChord(canonical) : undefined
    },
    [chord],
  )
  return { hint, chord }
}
