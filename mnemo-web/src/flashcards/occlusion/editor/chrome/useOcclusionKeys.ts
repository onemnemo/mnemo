import { useCallback, type KeyboardEvent as ReactKeyboardEvent } from "react"

import { isEditableTarget } from "@/keybinds/chord"
import { useLocalActions } from "@/keybinds/local"

import { ACTION_NAMESPACE, type EditorAction } from "../keys"
import type { OcclusionEditor } from "../useOcclusionEditor"

// Keys are handled on the editor root because a dialog would silence a window listener.
export function useOcclusionKeys(editor: OcclusionEditor): (event: ReactKeyboardEvent) => void {
  const actionFor = useLocalActions(ACTION_NAMESPACE)
  const { perform } = editor

  return useCallback(
    (event) => {
      const native = event.nativeEvent
      // Portalled menus bubble their keys through React. Only the Cards list popover is the editor's own.
      const target = native.target as Element
      const own = event.currentTarget.contains(target) || target.closest?.("[data-editor-keys]")
      if (native.defaultPrevented || !own) return
      if (isEditableTarget(native.target)) return
      // Keeps select typeahead and the tag chip Delete.
      if (target.closest?.('[role="combobox"], [data-no-editor-keys]')) return

      const hit = actionFor(native)
      if (!hit) return
      const action = hit.actionId.slice(ACTION_NAMESPACE.length + 1) as EditorAction
      if (native.repeat && !action.startsWith("nudge")) return
      // Delete on a footer button acts on that control.
      if (action === "delete" && target.closest?.('button, [role="radio"]') && !target.closest?.("[data-card-row]")) return
      if (perform(action)) event.preventDefault()
    },
    [actionFor, perform],
  )
}
