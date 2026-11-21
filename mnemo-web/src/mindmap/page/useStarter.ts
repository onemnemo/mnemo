import { useCallback, useEffect, useRef, useState } from "react"

/** The starter card is up for a new map until the map holds more than it opened with, or it is closed. */
export function useStarter(initial: boolean, elementCount: number | null): { open: boolean; close: () => void } {
  const [open, setOpen] = useState(initial)
  const baseline = useRef<number | null>(null)

  useEffect(() => {
    if (elementCount === null) return
    if (baseline.current === null) baseline.current = elementCount
    else if (elementCount > baseline.current) setOpen(false)
  }, [elementCount])

  const close = useCallback(() => setOpen(false), [])
  return { open, close }
}
