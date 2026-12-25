import { useLayoutEffect, useState, type RefObject } from "react"

/** True once the top of the table is above the visible area. Only measured while `watch` is true. */
export function useScrolledPast(gridRef: RefObject<HTMLElement | null>, scrollerOf: () => HTMLElement | null, watch: boolean): boolean {
  const [scrolledPast, setScrolledPast] = useState(false)
  useLayoutEffect(() => {
    const scroller = watch ? scrollerOf() : null
    if (!scroller) {
      setScrolledPast(false)
      return
    }
    const measure = () => {
      const grid = gridRef.current?.getBoundingClientRect()
      if (grid) setScrolledPast(grid.top < scroller.getBoundingClientRect().top)
    }
    measure()
    scroller.addEventListener("scroll", measure, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      scroller.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
    }
  }, [gridRef, watch, scrollerOf])

  return scrolledPast
}
