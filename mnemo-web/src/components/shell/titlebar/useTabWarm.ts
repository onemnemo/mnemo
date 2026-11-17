import { useCallback, useEffect, useRef } from "react"

/** How long the pointer rests on a tab before the page behind it is warmed. */
export const WARM_HOVER_MS = 80

/** Warms a tab after the pointer or the keyboard has rested on it for a moment. */
export function useTabWarm(warm: ((id: string) => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }, [])

  useEffect(() => cancel, [cancel])

  const rest = useCallback(
    (id: string) => {
      cancel()
      if (warm) timer.current = setTimeout(() => warm(id), WARM_HOVER_MS)
    },
    [warm, cancel],
  )

  return { rest, cancel }
}
