import { useEffect, useRef } from "react"

import { isModalOpen } from "@/lib/modal"
import { isNativeKeyRefusal } from "@/lib/native-keys"

export function usePageKeys(handler: (event: KeyboardEvent) => void): void {
  const live = useRef(handler)
  live.current = handler

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isPageKey(event)) {
        return
      }
      live.current(event)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}

export function isPageKey(event: KeyboardEvent): boolean {
  if (event.target !== document.body || event.key === "Tab" || isModalOpen()) {
    return false
  }
  if (event.defaultPrevented && !isNativeKeyRefusal(event)) {
    return false
  }
  const chord = event.ctrlKey || event.metaKey
  return !(chord && window.getSelection()?.isCollapsed === false)
}
