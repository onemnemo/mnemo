import { useEffect } from "react"

import { useOverviewStore } from "../store"
import { findTileElement } from "../tile/find-tile"

// Waits one task because the library's Modal returns focus to its opener on close.
export function useFocusAddedTile(): void {
  const lastAddedId = useOverviewStore((state) => state.lastAddedId)
  const isLibraryOpen = useOverviewStore((state) => state.isLibraryOpen)

  useEffect(() => {
    if (lastAddedId === null || isLibraryOpen) return
    const timer = window.setTimeout(() => {
      const tile = findTileElement(lastAddedId)
      if (tile) {
        tile.focus({ preventScroll: true })
        tile.scrollIntoView({ block: "nearest" })
      }
      useOverviewStore.getState().clearLastAdded()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [lastAddedId, isLibraryOpen])
}
