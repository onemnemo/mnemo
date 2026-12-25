import { useContext, useLayoutEffect, useState, type CSSProperties } from "react"

import { NoteOverhangContext } from "@/lib/scroller-context"

/** The host sets `--db-reach`. It is how far past the text column the element may go. */
export function reachOf(el: Element): number {
  return Number.parseFloat(getComputedStyle(el).getPropertyValue("--db-reach")) || 0
}

/** The width of the text column. Removes the negative margin added by {@link reachStyle}. */
export function columnWidthOf(el: Element): number {
  const applied = -Number.parseFloat(getComputedStyle(el).marginRight) || 0
  return el.getBoundingClientRect().width - Math.max(0, applied)
}

/** Only reach past the text column when the content is wider than it. */
export function reachStyle(reach: number, wide: boolean): CSSProperties | undefined {
  return wide && reach > 0 ? { marginRight: -reach } : undefined
}

/** The toolbar reads this variable to end where the table or board ends. */
export const END_VAR = "--db-end"

/** Sets {@link END_VAR} without rendering the view around the toolbar again. */
export function useContentEnd(el: HTMLElement | null, end: number) {
  useLayoutEffect(() => {
    const root = el?.closest<HTMLElement>("[data-database-state]")
    root?.style.setProperty(END_VAR, `${String(end)}px`)
    return () => void root?.style.removeProperty(END_VAR)
  }, [el, end])
}

/** For a sideways scroller whose first child is its content, like the row of board columns. */
export function useContentReach(scroller: HTMLElement | null): CSSProperties | undefined {
  const [state, setState] = useState({ reach: 0, past: 0 })
  const overhang = useContext(NoteOverhangContext)
  useLayoutEffect(() => {
    if (!scroller) return undefined
    const measure = () => {
      const content = scroller.firstElementChild?.getBoundingClientRect().width ?? 0
      const reach = reachOf(scroller)
      const past = Math.max(0, Math.round(content - columnWidthOf(scroller)))
      setState((current) => (current.reach === reach && current.past === past ? current : { reach, past }))
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(scroller)
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild)
    return () => observer?.disconnect()
  }, [scroller, overhang])
  useContentEnd(scroller, Math.min(state.reach, state.past))
  return reachStyle(state.reach, state.past > 0)
}
