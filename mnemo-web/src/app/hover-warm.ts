import { warmTabData, warmTabRoute } from "@/app/prefetch"

// Hover delay before warming. A pointer that moves across a list without stopping warms nothing.
export const WARM_ON_HOVER_MS = 60

// A page drawn under a resting cursor gets pointerenter without any movement. Waiting for the first
// move keeps those reads out of startup.
let pointerMoved = false
let watching = false

function watchPointer(): void {
  if (watching || typeof window === "undefined") return
  watching = true
  const moved = () => {
    pointerMoved = true
    window.removeEventListener("pointermove", moved, true)
  }
  window.addEventListener("pointermove", moved, true)
}

export function resetPointerForTests(): void {
  pointerMoved = false
  watching = false
}

export interface HoverWarm {
  enter: () => void
  leave: () => void
  press: () => void
  dispose: () => void
}

/** Warms a link's page before the click. A resting pointer warms its data and a press warms its code too. */
export function createHoverWarm(route: () => string | null): HoverWarm {
  watchPointer()
  let timer: ReturnType<typeof setTimeout> | undefined
  const leave = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    enter: () => {
      leave()
      const target = pointerMoved ? route() : null
      if (target) timer = setTimeout(() => warmTabData(target), WARM_ON_HOVER_MS)
    },
    leave,
    press: () => {
      leave()
      const target = route()
      if (target) warmTabRoute(target)
    },
    dispose: leave,
  }
}
