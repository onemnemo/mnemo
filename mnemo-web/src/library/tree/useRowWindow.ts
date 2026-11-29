import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { RefObject } from "react"

// A 30px row and the 1px gap under it.
export const ROW_STRIDE = 31

const OVERSCAN = 12
const QUANTUM = 4
// A pane that has not laid out reports no height so assume a tall window.
const UNMEASURED_HEIGHT = 900

export interface RowWindow {
  start: number
  end: number
}

// The list can sit below other content. Read the slice from where the list starts.
export function useRowWindow({
  count,
  scrollRef,
  listRef,
  stride = ROW_STRIDE,
}: {
  count: number
  scrollRef: RefObject<HTMLElement | null>
  listRef: RefObject<HTMLElement | null>
  stride?: number
}) {
  const [range, setRange] = useState<RowWindow>({ start: 0, end: Math.min(count, 48) })
  const frame = useRef(0)

  const measure = useCallback(() => {
    const view = scrollRef.current
    const list = listRef.current
    if (!view || !list) return
    const listTop = list.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop
    const height = view.clientHeight || UNMEASURED_HEIGHT
    const first = Math.floor((view.scrollTop - listTop) / stride) - OVERSCAN
    const last = Math.ceil((view.scrollTop + height - listTop) / stride) + OVERSCAN
    const start = Math.min(count, Math.max(0, Math.floor(first / QUANTUM) * QUANTUM))
    const end = Math.min(count, Math.max(start, Math.ceil(last / QUANTUM) * QUANTUM))
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [count, scrollRef, listRef, stride])

  useLayoutEffect(measure)

  // Resubscribes only when the scroller or list changes so a remount is picked up.
  const subscribed = useRef<{ view: HTMLElement; list: HTMLElement | null; measure: () => void; teardown: () => void } | null>(null)
  useEffect(() => {
    const view = scrollRef.current
    const list = listRef.current
    const current = subscribed.current
    if (current && current.view === view && current.list === list && current.measure === measure) return
    current?.teardown()
    subscribed.current = null
    if (!view) return
    measure()
    const schedule = () => {
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(measure)
    }
    view.addEventListener("scroll", schedule, { passive: true })
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule)
    // Content above the list can change height with no scroll so the list moves inside the scroller.
    if (observer) {
      observer.observe(view)
      for (let node = list; node && node !== view; node = node.parentElement) observer.observe(node)
    }
    subscribed.current = {
      view,
      list,
      measure,
      teardown: () => {
        cancelAnimationFrame(frame.current)
        view.removeEventListener("scroll", schedule)
        observer?.disconnect()
      },
    }
  })
  useEffect(
    () => () => {
      subscribed.current?.teardown()
      subscribed.current = null
    },
    [],
  )

  const scrollToIndex = useCallback(
    (index: number) => {
      const view = scrollRef.current
      const list = listRef.current
      if (!view || !list) return
      const listTop = list.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop
      const top = listTop + index * stride
      const bottom = top + stride - 1
      if (top < view.scrollTop) view.scrollTop = top
      else if (bottom > view.scrollTop + view.clientHeight) view.scrollTop = bottom - view.clientHeight
    },
    [scrollRef, listRef, stride],
  )

  return { start: Math.min(range.start, count), end: Math.min(range.end, count), scrollToIndex }
}
