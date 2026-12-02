import { useEffect, useMemo, useRef } from "react"

import { createHoverWarm } from "@/app/hover-warm"

/** Pointer handlers that warm a route ahead of the click. Spread them onto the link. */
export function useWarmOnHover(route: string | null) {
  const current = useRef(route)
  current.current = route
  const warm = useMemo(() => createHoverWarm(() => current.current), [])

  useEffect(() => warm.dispose, [warm])

  return useMemo(
    () => ({
      onPointerEnter: warm.enter,
      onPointerLeave: warm.leave,
      onPointerDown: (event: { button: number }) => {
        if (event.button === 0) warm.press()
      },
    }),
    [warm],
  )
}
