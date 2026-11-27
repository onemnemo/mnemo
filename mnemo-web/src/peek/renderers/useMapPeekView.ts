import { useCallback, useState } from "react"

import { MAP_PEEK_VIEW_KEY, readMapPeekView, type MapPeekView } from "./map-view"

/** Which of the two looks the map peek shows, remembered across sessions. Opens on the map. */
export function useMapPeekView(): readonly [MapPeekView, (next: MapPeekView) => void] {
  const [view, setView] = useState<MapPeekView>(readMapPeekView)
  const choose = useCallback((next: MapPeekView) => {
    setView(next)
    try {
      localStorage.setItem(MAP_PEEK_VIEW_KEY, next)
    } catch {
      // Non-fatal: the choice still applies for this session.
    }
  }, [])
  return [view, choose]
}
