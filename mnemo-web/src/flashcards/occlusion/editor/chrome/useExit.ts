import { useEffect, useRef, useState, type RefObject, type TransitionEvent } from "react"

export interface Exit<T> {
  shown: T | null
  leaving: boolean
  ref: RefObject<HTMLDivElement | null>
  onTransitionEnd: (event: TransitionEvent) => void
}

export function useExit<T extends object>(value: T | null): Exit<T> {
  const [kept, setKept] = useState<T | null>(value)
  const ref = useRef<HTMLDivElement>(null)
  if (value !== null && !sameFields(value, kept)) setKept(value)

  const leaving = value === null && kept !== null
  useEffect(() => {
    if (!leaving) return
    const seconds = parseFloat(ref.current ? getComputedStyle(ref.current).transitionDuration : "0")
    if (!(seconds > 0)) return setKept(null)
    // A hidden pane or interrupted transition never fires its end event.
    const timer = window.setTimeout(() => setKept(null), seconds * 1000 + 50)
    return () => window.clearTimeout(timer)
  }, [leaving])

  return {
    shown: value ?? kept,
    leaving,
    ref,
    onTransitionEnd: (event) => {
      if (leaving && event.target === event.currentTarget && event.propertyName === "opacity") setKept(null)
    },
  }
}

function sameFields(a: object, b: object | null): boolean {
  if (!b) return false
  const left = Object.entries(a)
  return left.length === Object.keys(b).length && left.every(([key, value]) => (b as Record<string, unknown>)[key] === value)
}
