import { useCallback, useEffect, useRef } from "react"

export const WARM_HOVER_MS = 80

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

  // A press warms without the hover delay because a click follows.
  const now = useCallback(
    (id: string) => {
      cancel()
      warm?.(id)
    },
    [warm, cancel],
  )

  return { rest, now, cancel }
}
