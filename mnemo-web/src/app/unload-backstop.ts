import { isAnythingDirty } from "./shutdown"

export function installUnloadBackstop(): () => void {
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!isAnythingDirty()) return
    event.preventDefault()
    // Older Chromium prompts on returnValue rather than on a cancelled event.
    event.returnValue = true
  }

  window.addEventListener("beforeunload", onBeforeUnload)
  return () => window.removeEventListener("beforeunload", onBeforeUnload)
}
