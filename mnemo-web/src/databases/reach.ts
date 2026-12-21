import { useContext, useLayoutEffect, useState, type CSSProperties } from "react"

import { NoteOverhangContext } from "@/lib/scroller-context"

/** How far past the text column the element may reach, from the `--db-reach` its host sets. */
export function reachOf(el: Element): number {
  return Number.parseFloat(getComputedStyle(el).getPropertyValue("--db-reach")) || 0
}

/** The element's width without the reach it was given, which is the text column's width. */
export function columnWidthOf(el: Element): number {
  const applied = -Number.parseFloat(getComputedStyle(el).marginRight) || 0
  return el.getBoundingClientRect().width - Math.max(0, applied)
}

/** Runs the element past the text column only when its content is wider than the column, so a narrow table or board leaves the page margin alone. */
export function reachStyle(reach: number, wide: boolean): CSSProperties | undefined {
  return wide && reach > 0 ? { marginRight: -reach } : undefined
}

/** The reach style for a sideways scroller whose first child is its content, such as the board's row of columns. */
export function useContentReach(scroller: HTMLElement | null): CSSProperties | undefined {
  const [state, setState] = useState({ reach: 0, wide: false })
  const overhang = useContext(NoteOverhangContext)
  useLayoutEffect(() => {
    if (!scroller) return undefined
    const measure = () => {
      const content = scroller.firstElementChild?.getBoundingClientRect().width ?? 0
      const reach = reachOf(scroller)
      const wide = content > columnWidthOf(scroller) + 0.5
      setState((current) => (current.reach === reach && current.wide === wide ? current : { reach, wide }))
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(scroller)
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild)
    return () => observer?.disconnect()
  }, [scroller, overhang])
  return reachStyle(state.reach, state.wide)
}
