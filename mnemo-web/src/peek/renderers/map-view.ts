import { useCallback, useState } from "react"

export type MapPeekView = "map" | "outline"

const KEY = "mnemo.peek.mapView"

export function readMapPeekView(): MapPeekView {
  try {
    return localStorage.getItem(KEY) === "outline" ? "outline" : "map"
  } catch {
    return "map"
  }
}

/** Which of the two looks the map peek shows, remembered across sessions. Opens on the map. */
export function useMapPeekView(): readonly [MapPeekView, (next: MapPeekView) => void] {
  const [view, setView] = useState<MapPeekView>(readMapPeekView)
  const choose = useCallback((next: MapPeekView) => {
    setView(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Non-fatal: the choice still applies for this session.
    }
  }, [])
  return [view, choose]
}
