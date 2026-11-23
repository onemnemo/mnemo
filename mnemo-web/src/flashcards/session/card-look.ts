import { useSyncExternalStore } from "react"

export type CardLook = "slab" | "page"

export const CARD_LOOK_KEY = "mnemo.flashcards.cardLook"
export const CARD_LOOK_EVENT = "mnemo:flashcards-card-look"

const DEFAULT_LOOK: CardLook = "slab"

function readLook(): CardLook {
  try {
    const stored = localStorage.getItem(CARD_LOOK_KEY)
    return stored === "slab" || stored === "page" ? stored : DEFAULT_LOOK
  } catch {
    return DEFAULT_LOOK
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(CARD_LOOK_EVENT, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(CARD_LOOK_EVENT, notify)
  }
}

export function useCardLook(): CardLook {
  return useSyncExternalStore(subscribe, readLook, () => DEFAULT_LOOK)
}
