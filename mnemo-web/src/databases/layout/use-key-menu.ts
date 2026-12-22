/** Returns focus to a view after a row menu opened from the keyboard closes. */

import { useCallback, useMemo, useRef } from "react"

export interface KeyMenu {
  /** Call when a key opens the menu. */
  opened: () => void
  /** The menu's `onCloseAutoFocus`. Focus stays where the chosen item put it, as with Rename. */
  onMenuClosed: (event: Event) => void
}

/** `focusView` must be stable. */
export function useKeyMenu(focusView: () => void): KeyMenu {
  const fromKeys = useRef(false)
  const opened = useCallback(() => {
    fromKeys.current = true
  }, [])
  const onMenuClosed = useCallback(
    (event: Event) => {
      if (!fromKeys.current) return
      fromKeys.current = false
      event.preventDefault()
      if (document.activeElement === null || document.activeElement === document.body) focusView()
    },
    [focusView],
  )
  return useMemo(() => ({ opened, onMenuClosed }), [opened, onMenuClosed])
}
