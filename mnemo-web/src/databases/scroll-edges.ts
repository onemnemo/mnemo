import { useEffect, type RefObject } from "react"

const SCROLLING_MS = 800

/**
 * Marks a sideways scroller, and any strips that move with it, with the edges that hide content
 * (`data-db-fade="left right"`) and with `data-scrolling` while it moves, so CSS can fade the edges
 * and show the scrollbar only when it is in use.
 */
export function useScrollEdges(scroller: HTMLElement | null, followers: readonly RefObject<HTMLElement | null>[] = []): void {
  useEffect(() => {
    if (!scroller) return undefined
    let timer = 0
    const mark = (name: string, value: string | null) => {
      for (const el of [scroller, ...followers.map((ref) => ref.current)]) {
        if (!el) continue
        if (value === null) el.removeAttribute(name)
        else el.setAttribute(name, value)
      }
    }
    const update = () => {
      const edges = []
      if (scroller.scrollLeft > 0) edges.push("left")
      if (scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1) edges.push("right")
      mark("data-db-fade", edges.length > 0 ? edges.join(" ") : null)
    }
    const onScroll = () => {
      update()
      mark("data-scrolling", "")
      window.clearTimeout(timer)
      timer = window.setTimeout(() => mark("data-scrolling", null), SCROLLING_MS)
    }
    update()
    scroller.addEventListener("scroll", onScroll, { passive: true })
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update)
    observer?.observe(scroller)
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild)
    return () => {
      window.clearTimeout(timer)
      scroller.removeEventListener("scroll", onScroll)
      observer?.disconnect()
    }
    // The followers are refs, read when marking.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroller])
}
