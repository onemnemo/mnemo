/** Drag helpers for pointer capture and cancelling with Escape. */

import { useEffect, useRef } from "react"

/** Pointer movement under this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD = 4

/** Keeps move events coming to the element. Events still arrive in tests, where capture is missing. */
export function capture(element: HTMLElement, pointerId: number) {
  try {
    element.setPointerCapture(pointerId)
  } catch {
    // Not supported here.
  }
}

/** Calls `cancel` on Escape during a drag or resize. Runs before other key handlers. */
export function useEscapeWatch() {
  const off = useRef<(() => void) | null>(null)
  const stop = () => {
    off.current?.()
    off.current = null
  }
  const watch = (cancel: () => void) => {
    stop()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    window.addEventListener("keydown", onKey, true)
    off.current = () => window.removeEventListener("keydown", onKey, true)
  }
  useEffect(() => stop, [])
  return { watch, stop }
}
