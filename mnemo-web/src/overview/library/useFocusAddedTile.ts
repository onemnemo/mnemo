import { useEffect } from "react"

import { useOverviewStore } from "../store"
import { findTileElement } from "../tile/find-tile"

/**
 * Brings the tile the library just added into view and puts focus on it.
 *
 * Waits a task because the library's Modal hands focus back to its opener as it closes, and the
 * new tile has to be the last thing to ask.
 */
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
