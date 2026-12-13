import type { Keybind } from "./types"

// Computed here because the catalog API has no conflicts endpoint.
export function findConflicts(keybinds: readonly Keybind[]): Map<string, string[]> {
  const globalOwners = new Map<string, string[]>()
  const typingOwners = new Map<string, string[]>()
  for (const action of keybinds) {
    if (!action.enabled || action.scope !== "Global") continue
    for (const chord of chordsOf(action)) {
      push(globalOwners, chord, action.actionId)
      if (action.allowedDuringTextCapture) push(typingOwners, chord, action.actionId)
    }
  }

  const conflicts = new Map<string, string[]>()
  const scopeOwners = new Map<string, string[]>()

  for (const action of keybinds) {
    if (!action.enabled) continue
    const scope = action.scope === "Global" ? "global" : action.namespace

    for (const chord of chordsOf(action)) {
      const slot = `${scope}:${chord}`
      for (const other of scopeOwners.get(slot) ?? []) {
        push(conflicts, action.actionId, other)
        push(conflicts, other, action.actionId)
      }
      push(scopeOwners, slot, action.actionId)

      // Globals fire over the top of a local action so it must clear them.
      if (action.scope === "Global") continue
      // Editor actions only run while typing so a global that yields to typing never meets them.
      const owners = action.namespace === "editor" ? typingOwners : globalOwners
      for (const owner of owners.get(chord) ?? []) {
        push(conflicts, action.actionId, owner)
        push(conflicts, owner, action.actionId)
      }
    }
  }

  return conflicts
}

// Sequences are not chords and cannot clash with one.
function chordsOf(action: Keybind): string[] {
  return action.bindings
    .filter((binding) => binding.kind === "Chord" && binding.chord)
    .map((binding) => binding.chord as string)
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const existing = map.get(key)
  if (!existing) map.set(key, [value])
  else if (!existing.includes(value)) existing.push(value)
}
