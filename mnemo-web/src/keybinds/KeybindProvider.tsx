import { type ReactNode, useEffect } from "react"

import { isModalOpen } from "@/lib/modal"

import { isEditableTarget, matchesEvent, parseChord } from "./chord"
import { fetchKeybinds } from "./api"
import { getKeybindHandler } from "./registry"
import { useKeybindStore } from "./store"

// Local actions belong to the active editor.
// allowedDuringTextCapture actions still fire while a text field has focus.
export function KeybindProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    let cancelled = false
    fetchKeybinds()
      .then((keybinds) => {
        if (!cancelled) useKeybindStore.getState().setKeybinds(keybinds)
      })
      .catch(() => {
        // Shortcuts stay inactive without a catalog.
      })

    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.repeat) return
      // A dialog owns the keyboard so navigating away would unmount what it is editing.
      if (isModalOpen()) return
      const inTextCapture = isEditableTarget(event.target)

      for (const keybind of useKeybindStore.getState().keybinds) {
        if (keybind.scope !== "Global" || !keybind.enabled) continue
        if (inTextCapture && !keybind.allowedDuringTextCapture) continue
        const handler = getKeybindHandler(keybind.actionId)
        if (!handler) continue

        for (const binding of keybind.bindings) {
          if (binding.kind !== "Chord" || !binding.chord) continue
          if (matchesEvent(parseChord(binding.chord), event)) {
            event.preventDefault()
            handler()
            return
          }
        }
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      cancelled = true
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  return <>{children}</>
}
