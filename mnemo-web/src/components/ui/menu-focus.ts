import { useLayoutEffect, useMemo, useRef } from "react"

// An item that puts a caret on screen must suppress the focus return. A predicate asks once the chosen item has run.
export type OpensDialog = boolean | (() => boolean)

export function closeFocusHandler(opensDialog: OpensDialog | undefined): ((event: Event) => void) | undefined {
  if (!opensDialog) return undefined
  return (event) => {
    if (opensDialog === true || opensDialog()) event.preventDefault()
  }
}

/**
 * For a menu item that opens a picker: `choose` from the item's `onSelect`, `opensDialog` to the
 * menu. The picker opens once the menu has fully closed. Opened sooner, the fading menu takes the
 * focus back under the pointer and the picker closes again.
 */
export function useOpenAfterMenu(open: () => void): { choose: () => void; opensDialog: () => boolean } {
  const pending = useRef(false)
  const latest = useRef(open)
  useLayoutEffect(() => {
    latest.current = open
  })
  return useMemo(
    () => ({
      choose: () => {
        pending.current = true
      },
      opensDialog: () => {
        if (!pending.current) return false
        pending.current = false
        latest.current()
        return true
      },
    }),
    [],
  )
}
