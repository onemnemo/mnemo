/** Which row the pointer is on, for the controls that show beside it. */

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"

export function useRowHover(scroller: () => HTMLElement | null) {
  const [hover, setHover] = useState<string | null>(null)
  // A scroll moves rows under a still pointer. Following them would draw the view again for every row passed.
  const scrolled = useRef(false)

  useEffect(() => {
    const target: HTMLElement | Window = scroller() ?? window
    const onScroll = () => {
      if (scrolled.current) return
      scrolled.current = true
      setHover(null)
    }
    target.addEventListener("scroll", onScroll, { passive: true })
    return () => target.removeEventListener("scroll", onScroll)
  }, [scroller])

  const onEnter = useCallback((rowId: string) => {
    if (!scrolled.current) setHover(rowId)
  }, [])
  const onLeave = useCallback((rowId: string) => {
    if (!scrolled.current) setHover((current) => (current === rowId ? null : current))
  }, [])
  const clear = useCallback(() => {
    if (!scrolled.current) setHover(null)
  }, [])
  // The row under the pointer takes the controls back once the pointer itself moves.
  const onMove = useCallback((event: PointerEvent<HTMLElement>) => {
    if (!scrolled.current) return
    scrolled.current = false
    const at = event.target instanceof Element ? event.target.closest("[data-row-id], [data-row-gutter]") : null
    setHover(at?.getAttribute("data-row-id") ?? at?.getAttribute("data-row-gutter") ?? null)
  }, [])

  return { hover, onEnter, onLeave, onMove, clear }
}
