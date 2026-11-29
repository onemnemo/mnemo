import { useRef, useState } from "react"

// Radix runs the item action in flushSync while the menu traps focus so openFromMenu waits a microtask.
// opensEditor stops focus returning to the menu which would take the caret back out.
export function useInlineEditor(): {
  editing: boolean
  openFromMenu: () => void
  open: () => void
  close: () => void
  opensEditor: () => boolean
} {
  const [editing, setEditing] = useState(false)
  const fromMenu = useRef(false)

  return {
    editing,
    openFromMenu: () => {
      fromMenu.current = true
      queueMicrotask(() => setEditing(true))
    },
    open: () => setEditing(true),
    close: () => setEditing(false),
    /** Answers once so the result is the same whether the menu asks before or after the mount. */
    opensEditor: () => {
      const held = fromMenu.current
      fromMenu.current = false
      return held
    },
  }
}
