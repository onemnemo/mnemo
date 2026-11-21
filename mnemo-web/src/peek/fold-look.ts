import { useSyncExternalStore } from "react"

export type FoldLook = "tab" | "strip"

export const FOLD_LOOK_KEY = "mnemo.peek.foldLook"
export const FOLD_STRIP_WIDTH = 44

function readLook(): FoldLook {
  try {
    return localStorage.getItem(FOLD_LOOK_KEY) === "strip" ? "strip" : "tab"
  } catch {
    return "tab"
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  return () => {
    window.removeEventListener("storage", notify)
  }
}

export function useFoldLook(): FoldLook {
  return useSyncExternalStore(subscribe, readLook, () => "tab")
}
