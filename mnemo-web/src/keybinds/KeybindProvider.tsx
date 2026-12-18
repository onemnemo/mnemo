import { type ReactNode, useEffect } from "react"

import { isModalOpen } from "@/lib/modal"

import { isEditableTarget, matchesEvent, parseChord } from "./chord"
import { fetchKeybinds } from "./api"
import { loadKeybinds } from "./load"
import { getKeybindHandler } from "./registry"
import { useKeybindStore } from "./store"

// Local actions belong to the active editor.
// allowedDuringTextCapture actions still fire while a text field has focus.
export function KeybindProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const stopLoading = loadKeybinds(fetchKeybinds, (keybinds) =>
      useKeybindStore.getState().setKeybinds(keybinds),
    )

    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.repeat) return
      const inTextCapture = isEditableTarget(event.target)

      for (const keybind of useKeybindStore.getState().keybinds) {
        if (keybind.scope !== "Global" || !keybind.enabled) continue
        if (inTextCapture && !keybind.allowedDuringTextCapture) continue
        const handler = getKeybindHandler(keybind.actionId)
        if (!handler) continue

        for (const binding of keybind.bindings) {
          if (binding.kind !== "Chord" || !binding.chord) continue
          if (matchesEvent(parseChord(binding.chord), event)) {
            // A dialog owns the keyboard so navigating away would unmount what it is editing.
            // Checked only on a match since the query searches the whole document.
            if (isModalOpen()) return
            event.preventDefault()
            handler()
            return
          }
        }
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      stopLoading()
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  return <>{children}</>
}
