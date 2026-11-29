// Charts drawn at fixed coordinates need the real width since stretching distorts the stroke.

import { useCallback, useRef, useState } from "react"

export interface MeasuredWidth<T extends HTMLElement> {
  // A callback ref because the element often appears only after data arrives.
  ref: (element: T | null) => void
  width: number
}

export function useMeasuredWidth<T extends HTMLElement = HTMLDivElement>(): MeasuredWidth<T> {
  const [width, setWidth] = useState(0)
  const watching = useRef<ResizeObserver | null>(null)

  const ref = useCallback((element: T | null) => {
    watching.current?.disconnect()
    watching.current = null
    if (element === null) return

    // A hidden or detached element measures 0 and is ignored.
    const apply = (measured: number) => {
      if (measured > 0) setWidth(measured)
    }

    // The first read is synchronous because the observer callback arrives a frame late.
    const contentWidth = () => {
      const style = getComputedStyle(element)
      return element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
    }
    apply(contentWidth())

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry !== undefined) apply(entry.contentRect.width)
    })

    observer.observe(element)
    watching.current = observer
  }, [])

  return { ref, width }
}
