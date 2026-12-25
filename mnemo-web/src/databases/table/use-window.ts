/**
 * Picks which rows of a long list to mount, based on the element that scrolls the note. Rects are read
 * only while the list is near the screen. This keeps off-screen tables cheap.
 */

import { useCallback, useContext, useLayoutEffect, useRef, useState, type RefObject } from "react"

import { NoteScrollerContext } from "@/lib/scroller-context"

import { scrollToReveal } from "./grid-keys"

export const ROW_HEIGHT = 38
export const HEADER_HEIGHT = 36
export const OVERSCAN = 10

/** The window moves this many rows at a time to avoid re-rendering on every row. */
export const WINDOW_STEP = 4

/** Rows mounted before the first measurement, about one screen. */
const FIRST_PAINT_ROWS = 40

const SCROLLING = new Set(["auto", "scroll", "overlay"])

export interface WindowRange {
  readonly start: number
  readonly end: number
}

/** `hiddenAbove` is how far the list's top is above the scroller's top. `viewport` is the scroller's height. */
export function windowRange(count: number, hiddenAbove: number, viewport: number, rowHeight = ROW_HEIGHT, overscan = OVERSCAN): WindowRange {
  const first = Math.floor(hiddenAbove / rowHeight / WINDOW_STEP) * WINDOW_STEP
  const shown = Math.ceil(viewport / rowHeight)
  const start = Math.min(Math.max(0, first - overscan), count)
  const end = Math.max(start, Math.min(count, first + WINDOW_STEP + shown + overscan))
  return { start, end }
}

/** The nearest ancestor that scrolls vertically. Skips a table's own scroller because it only scrolls sideways. */
export function findVerticalScroller(from: HTMLElement | null): HTMLElement | null {
  for (let el = from?.parentElement ?? null; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (!SCROLLING.has(style.overflowY)) continue
    const alsoSideways = SCROLLING.has(style.overflowX)
    if (alsoSideways && el.scrollHeight <= el.clientHeight + 1) continue
    return el
  }
  return null
}

/** Scrolls just enough to show the row at `index`. Works from the index because the row may not be mounted. */
export function revealRow(body: HTMLElement | null, scroller: HTMLElement | null, index: number): void {
  if (!body || !scroller) return
  const bodyTop = body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
  const next = scrollToReveal(bodyTop + index * ROW_HEIGHT, ROW_HEIGHT, scroller.scrollTop, scroller.clientHeight, ROW_HEIGHT)
  if (next !== scroller.scrollTop) scroller.scrollTop = next
}

export function useWindowedRows(count: number, bodyRef: RefObject<HTMLElement | null>): WindowRange {
  const provided = useContext(NoteScrollerContext)
  const [range, setRange] = useState<WindowRange>(() => ({ start: 0, end: Math.min(count, FIRST_PAINT_ROWS) }))
  const near = useRef(true)
  const countRef = useRef(count)
  countRef.current = count

  const scrollerRef = useRef<HTMLElement | null>(null)

  const measure = useCallback(() => {
    const body = bodyRef.current
    if (!body) return
    const scroller = scrollerRef.current
    const viewport = scroller ? scroller.clientHeight || scroller.getBoundingClientRect().height : window.innerHeight
    const top = scroller ? scroller.getBoundingClientRect().top : 0
    const next = windowRange(countRef.current, top - body.getBoundingClientRect().top, viewport)
    setRange((current) => (current.start === next.start && current.end === next.end ? current : next))
  }, [bodyRef])

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined
    const scroller = provided?.current ?? findVerticalScroller(body)
    scrollerRef.current = scroller
    const target: HTMLElement | Window = scroller ?? window
    const onScroll = () => {
      if (near.current) measure()
    }

    let observer: IntersectionObserver | undefined
    if (typeof IntersectionObserver !== "undefined") {
      near.current = false
      observer = new IntersectionObserver(
        (entries) => {
          near.current = entries.some((entry) => entry.isIntersecting)
          if (near.current) measure()
        },
        { root: scroller, rootMargin: "300px 0px" },
      )
      observer.observe(body)
    }
    let resize: ResizeObserver | undefined
    if (typeof ResizeObserver !== "undefined" && scroller) {
      resize = new ResizeObserver(onScroll)
      resize.observe(scroller)
      // Content above the table can change height. That moves the table without a scroll event.
      const flow = body.closest(".ProseMirror")
      if (flow) resize.observe(flow)
    }

    target.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    measure()
    return () => {
      target.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
      observer?.disconnect()
      resize?.disconnect()
    }
  }, [bodyRef, provided, measure])

  // A new row count changes the range's limits without a scroll event.
  useLayoutEffect(() => {
    if (near.current) measure()
  }, [count, measure])

  return { start: Math.min(range.start, count), end: Math.min(range.end, count) }
}
