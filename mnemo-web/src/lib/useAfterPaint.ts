import { useEffect, useState } from "react"

// A window that is not visible paints no frames, so the wait falls back to a timer there.
const HIDDEN_FALLBACK_MS = 16

/**
 * Passes a value on only once a frame has painted with it absent, so what depends on it mounts
 * after the first paint instead of inside the task that produced it. Null goes through at once.
 */
export function useAfterPaint<T>(value: T | null): T | null {
  const [released, setReleased] = useState<T | null>(null)

  useEffect(() => {
    if (value === null) return
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const release = () => setReleased(value)
    const afterTask = () => {
      timer = setTimeout(release, 0)
    }
    const arm = () => {
      document.removeEventListener("visibilitychange", onVisibility)
      if (document.visibilityState === "hidden") {
        timer = setTimeout(release, HIDDEN_FALLBACK_MS)
        return
      }
      document.addEventListener("visibilitychange", onVisibility)
      // The callback runs before the frame paints, so the task queued from it runs after.
      frame = requestAnimationFrame(afterTask)
    }
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      arm()
    }
    arm()
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [value])

  return value !== null && released === value ? value : null
}
