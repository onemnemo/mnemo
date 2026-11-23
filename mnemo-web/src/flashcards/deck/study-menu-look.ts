import { useSyncExternalStore } from "react"

export type StudyMenuLook = "tidy" | "described" | "chooser"

export const STUDY_MENU_LOOKS: readonly StudyMenuLook[] = ["tidy", "described", "chooser"]
export const STUDY_MENU_LOOK_KEY = "mnemo.flashcards.studyMenuLook"
export const STUDY_MENU_LOOK_EVENT = "mnemo:flashcards-study-menu-look"

function readLook(): StudyMenuLook {
  try {
    const value = localStorage.getItem(STUDY_MENU_LOOK_KEY)
    return STUDY_MENU_LOOKS.find((look) => look === value) ?? "described"
  } catch {
    return "described"
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener(STUDY_MENU_LOOK_EVENT, notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener(STUDY_MENU_LOOK_EVENT, notify)
  }
}

export function useStudyMenuLook(): StudyMenuLook {
  return useSyncExternalStore(subscribe, readLook, () => "described")
}
