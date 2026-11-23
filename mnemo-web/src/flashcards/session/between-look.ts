import { useSyncExternalStore } from "react"

export type BetweenLook = "scorecard" | "set" | "ledger"

export const BETWEEN_LOOK_KEY = "mnemo.flashcards.betweenLook"
export const BETWEEN_LOOK_EVENT = "mnemo:flashcards-between-look"

const DEFAULT_LOOK: BetweenLook = "set"

function readLook(): BetweenLook {
  try {
    const stored = localStorage.getItem(BETWEEN_LOOK_KEY)
    return stored === "scorecard" || stored === "ledger" || stored === "set" ? stored : DEFAULT_LOOK
  } catch {
    return DEFAULT_LOOK
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(BETWEEN_LOOK_EVENT, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(BETWEEN_LOOK_EVENT, notify)
  }
}

export function useBetweenLook(): BetweenLook {
  return useSyncExternalStore(subscribe, readLook, () => DEFAULT_LOOK)
}
