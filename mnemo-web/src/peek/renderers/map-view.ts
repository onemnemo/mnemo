export type MapPeekView = "map" | "outline"

export const MAP_PEEK_VIEW_KEY = "mnemo.peek.mapView"

export function readMapPeekView(): MapPeekView {
  try {
    return localStorage.getItem(MAP_PEEK_VIEW_KEY) === "outline" ? "outline" : "map"
  } catch {
    return "map"
  }
}
