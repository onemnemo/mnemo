/** What a drag inside a database's own chrome needs: Escape to give it up, and move events that keep coming. */

import { useEffect, useRef } from "react"

/** Pointer movement under this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD = 4

/** A pointer capture keeps the move events coming off the element; where there is none (a test) the events still arrive. */
export function capture(element: HTMLElement, pointerId: number) {
  try {
    element.setPointerCapture(pointerId)
  } catch {
    // Not supported here.
  }
}

/** While a drag or resize is on, Escape (before anything else sees it) calls `cancel`. */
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
