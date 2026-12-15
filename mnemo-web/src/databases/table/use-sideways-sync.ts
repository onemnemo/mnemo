/** Syncs horizontal scroll between the table header and body. Focus can scroll the header too. */

import { useCallback, useRef, type RefObject } from "react"

interface ScrollEvent {
  currentTarget: HTMLElement
}

export function useSidewaysSync(headRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>) {
  // The header's scroll event arrives after the body has already scrolled further. Syncing from it would pull
  // the body back on every frame of a drag. Ignore header events at the position written here.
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
