/** Hands the keys back to a view after a row menu that was opened from the keyboard. */

import { useCallback, useMemo, useRef } from "react"

export interface KeyMenu {
  /** Call as a key opens the menu. */
  opened: () => void
  /** The menu's `onCloseAutoFocus`. Leaves the focus where the chosen item put it, as Rename does. */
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
