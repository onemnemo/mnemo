import { useSyncExternalStore } from "react"

export type TileLook = "cover" | "week" | "quiet"

export const TILE_LOOKS: readonly TileLook[] = ["cover", "week", "quiet"]
export const TILE_LOOK_KEY = "mnemo.flashcards.tileLook"
export const TILE_LOOK_EVENT = "mnemo:flashcards-tile-look"

function readLook(): TileLook {
  try {
    const value = localStorage.getItem(TILE_LOOK_KEY)
    return TILE_LOOKS.find((look) => look === value) ?? "cover"
  } catch {
    return "cover"
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(TILE_LOOK_EVENT, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(TILE_LOOK_EVENT, notify)
  }
}

export function useTileLook(): TileLook {
  return useSyncExternalStore(subscribe, readLook, () => "cover")
}
