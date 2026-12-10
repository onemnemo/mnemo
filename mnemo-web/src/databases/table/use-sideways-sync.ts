/** Keeps a table's header strip at the body's sideways scroll, and the body at the header's when focus scrolls the header. */

import { useCallback, useRef, type RefObject } from "react"

interface ScrollEvent {
  currentTarget: HTMLElement
}

export function useSidewaysSync(headRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>) {
  // The header's scroll event for a position written here arrives after the body has moved on. Following it would pull
  // the body back a step on every frame of a drag, so the header's own events at that position are ignored.
  const written = useRef<number | null>(null)

  const follow = useCallback(
    (left: number) => {
      const head = headRef.current
      if (!head || head.scrollLeft === left) return
      head.scrollLeft = left
      written.current = head.scrollLeft
    },
    [headRef],
  )

  const onBodyScroll = useCallback((event: ScrollEvent) => follow(event.currentTarget.scrollLeft), [follow])

  const onHeadScroll = useCallback(
    (event: ScrollEvent) => {
      const left = event.currentTarget.scrollLeft
      if (left === written.current) return
      written.current = null
      const body = bodyRef.current
      if (body && body.scrollLeft !== left) body.scrollLeft = left
    },
    [bodyRef],
  )

  return { follow, onBodyScroll, onHeadScroll }
}
