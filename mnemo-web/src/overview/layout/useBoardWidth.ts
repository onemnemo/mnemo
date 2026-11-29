import { useLayoutEffect, useRef, useState, type RefObject } from "react"

import { columnCountForWidth, FALLBACK_WIDTH } from "./metrics"

export interface BoardWidth<T extends HTMLElement> {
  ref: RefObject<T | null>
  columnCount: number
}

export function useBoardWidth<T extends HTMLElement = HTMLDivElement>(): BoardWidth<T> {
  const ref = useRef<T | null>(null)
  // Starts at the fallback width so an unmeasured board does not paint stacked.
  const [columnCount, setColumnCount] = useState(() => columnCountForWidth(FALLBACK_WIDTH))

  // A layout effect so the first measurement lands before paint.
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return

    // A detached or hidden board reports 0, so the last bucket is held.
    const apply = (width: number) => {
      if (width > 0) setColumnCount(columnCountForWidth(width))
    }

    // The observer's first callback comes a frame late.
    apply(element.clientWidth)

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      // Use contentRect because tiles are laid out inside the padding box.
      if (entry !== undefined) apply(entry.contentRect.width)
    })

    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { ref, columnCount }
}
