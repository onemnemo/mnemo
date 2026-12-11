import { useCallback, useEffect, useRef, useState } from "react"
import type { RefObject } from "react"

import { restoreTextSelection, suppressTextSelection } from "./drag-select"
import { holdCursor, type HeldCursor } from "./hold-cursor"

// Nothing domain-specific belongs in this file.

export interface Point {
  x: number
  y: number
}

// Structural so a native listener can pass its own event.
export interface DragPress {
  pointerId: number
  clientX: number
  clientY: number
  button: number
  pointerType: string
  target: EventTarget | null
}

export const DRAG_START_THRESHOLD = 5

// Measured from the press point so dragging back near the start cancels the drop.
export const COMMIT_DISTANCE = 24

export interface AutoScrollOptions {
  container: () => HTMLElement | Window | null
  zone?: number
  minStep?: number
  maxStep?: number
  intervalMs?: number
}

export interface GhostOptions<THandle> {
  // A point is capped at half the ghost size so a small ghost centres on the cursor.
  offset?: Point | ((handle: THandle) => Point)
  tiltDeg?: number
  clampToViewport?: boolean
}

export interface PointerDragOptions<THandle, TTarget, TPlan> {
  getKey: (handle: THandle) => string
  // Read fresh on each call so a mid-drag refetch cannot leave it stale.
  resolve: (pointer: Point, handle: THandle) => TTarget | null
  // An indicator is only drawn for a drop that has work to do.
  plan: (handle: THandle, target: TTarget) => TPlan | null
  onDrop: (plan: TPlan) => void
  sameTarget?: (a: TTarget | null, b: TTarget | null) => boolean
  ignorePressWithin?: string
  readonly ghost?: GhostOptions<THandle>
  readonly autoScroll?: AutoScrollOptions
  startThreshold?: number
  commitDistance?: number
  // Shown everywhere while the drag is on.
  cursor?: HeldCursor
}

export interface PointerDrag<THandle, TTarget> {
  // Non-null exactly while a drag is on screen.
  handle: THandle | null
  target: TTarget | null
  sourceKey: string | null
  ghostRef: RefObject<HTMLDivElement | null>
  // The layer calls this on mount so the ghost never paints at 0,0.
  placeGhost: () => void
  press: (event: DragPress, handle: THandle) => void
  suppressClick: (key: string) => boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function defaultSameTarget<TTarget>(a: TTarget | null, b: TTarget | null): boolean {
  return Object.is(a, b)
}

interface Press<THandle> {
  pointerId: number
  handle: THandle
  at: Point
}

interface Active<THandle> {
  handle: THandle
}

export function usePointerDrag<THandle, TTarget, TPlan>(
  options: PointerDragOptions<THandle, TTarget, TPlan>,
): PointerDrag<THandle, TTarget> {
  const [handle, setHandle] = useState<THandle | null>(null)
  const [target, setTarget] = useState<TTarget | null>(null)

  const pressed = useRef<Press<THandle> | null>(null)
  const active = useRef<Active<THandle> | null>(null)
  const pointer = useRef<Point>({ x: 0, y: 0 })
  const targetRef = useRef<TTarget | null>(null)
  const plannedRef = useRef<TPlan | null>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const teardown = useRef<(() => void) | null>(null)
  const releaseCursor = useRef<(() => void) | null>(null)
  const autoScrollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  // Keyed so a stray click elsewhere cannot use it.
  const dragged = useRef<string | null>(null)

  // Window listeners read options from a ref so a mid-drag re-render cannot leave them stale.
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  const placeGhost = useCallback(() => {
    const ghost = ghostRef.current
    if (!ghost) return
    const dragging = active.current?.handle
    if (!dragging) return

    const ghostOptions = latest.current.ghost
    const offsetOption = ghostOptions?.offset
    const tiltDeg = ghostOptions?.tiltDeg ?? 0
    const clampToViewport = ghostOptions?.clampToViewport ?? true

    // Layout size because a rotated bounding box would grow with the tilt and drift.
    const width = ghost.offsetWidth
    const height = ghost.offsetHeight

    let offsetX: number
    let offsetY: number
    if (typeof offsetOption === "function") {
      // A grabbed ghost keeps its grab point under the cursor.
      const raw = offsetOption(dragging)
      offsetX = raw.x
      offsetY = raw.y
    } else {
      const base = offsetOption ?? { x: 24, y: 14 }
      offsetX = Math.min(base.x, width / 2)
      offsetY = Math.min(base.y, height / 2)
    }

    let left = pointer.current.x - offsetX
    let top = pointer.current.y - offsetY
    if (clampToViewport) {
      left = clamp(left, 0, window.innerWidth - width)
      top = clamp(top, 0, window.innerHeight - height)
    }
    ghost.style.transform = `translate3d(${String(left)}px, ${String(top)}px, 0) rotate(${String(tiltDeg)}deg)`
  }, [])

  const stopAutoScroll = useCallback(() => {
    if (autoScrollTimer.current !== null) {
      clearInterval(autoScrollTimer.current)
      autoScrollTimer.current = null
    }
  }, [])

  // The scroll event this causes re-resolves the indicator.
  const autoScrollTick = useCallback(() => {
    if (!active.current) return
    const opts = latest.current.autoScroll
    const container = opts?.container()
    if (!opts || !container) return

    const zone = opts.zone ?? 40
    const minStep = opts.minStep ?? 9
    const maxStep = opts.maxStep ?? 18

    const isWindow = container instanceof Window
    const top = isWindow ? 0 : container.getBoundingClientRect().top
    const bottom = isWindow ? window.innerHeight : container.getBoundingClientRect().bottom
    const y = pointer.current.y

    let delta = 0
    if (y < top + zone) {
      const intensity = clamp((top + zone - y) / zone, 0, 1)
      delta = -(minStep + (maxStep - minStep) * intensity)
    } else if (y > bottom - zone) {
      const intensity = clamp((y - (bottom - zone)) / zone, 0, 1)
      delta = minStep + (maxStep - minStep) * intensity
    }
    if (delta === 0) return

    if (isWindow) window.scrollBy(0, delta)
    else container.scrollTop = clamp(container.scrollTop + delta, 0, container.scrollHeight - container.clientHeight)
  }, [])

  // The click that ends a drag arrives within the pointerup task. Later clicks are real.
  const expireSuppression = useCallback(() => {
    const key = dragged.current
    if (key === null) return
    setTimeout(() => {
      if (dragged.current === key) dragged.current = null
    }, 0)
  }, [])

  // Escape ends the drag with the button still held so the release or next key ends the wait.
  const expireSuppressionAfterEscape = useCallback(() => {
    const clear = () => {
      window.removeEventListener("pointerup", onRelease, true)
      window.removeEventListener("pointercancel", onRelease, true)
      window.removeEventListener("keydown", onKey, true)
    }
    const onRelease = () => {
      clear()
      expireSuppression()
    }
    const onKey = () => {
      clear()
      dragged.current = null
    }
    window.addEventListener("pointerup", onRelease, true)
    window.addEventListener("pointercancel", onRelease, true)
    window.addEventListener("keydown", onKey, true)
  }, [expireSuppression])

  const finish = useCallback(() => {
    stopAutoScroll()
    teardown.current?.()
    teardown.current = null
    pressed.current = null
    active.current = null
    targetRef.current = null
    plannedRef.current = null
    restoreTextSelection()
    releaseCursor.current?.()
    releaseCursor.current = null
    setHandle(null)
    setTarget(null)
  }, [stopAutoScroll])

  // Otherwise the app stays unselectable after an unmount mid-drag.
  useEffect(
    () => () => {
      stopAutoScroll()
      teardown.current?.()
      restoreTextSelection()
      releaseCursor.current?.()
    },
    [stopAutoScroll],
  )

  const press = useCallback(
    (event: DragPress, source: THandle) => {
      if (event.button !== 0 || teardown.current) return
      // Touch is left to the browser because a touch drag would lose the gesture to scrolling.
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return
      const ignore = latest.current.ignorePressWithin
      if (ignore && event.target instanceof Element && event.target.closest(ignore)) return

      const startThreshold = latest.current.startThreshold ?? DRAG_START_THRESHOLD
      const commitDistance = latest.current.commitDistance ?? COMMIT_DISTANCE

      dragged.current = null
      pressed.current = { pointerId: event.pointerId, handle: source, at: { x: event.clientX, y: event.clientY } }
      pointer.current = { x: event.clientX, y: event.clientY }

      const resolve = (): TTarget | null => {
        const dragging = active.current?.handle
        if (!dragging) return null
        return latest.current.resolve(pointer.current, dragging)
      }

      const syncTarget = () => {
        const from = pressed.current
        if (!from) return

        const travelled = Math.hypot(pointer.current.x - from.at.x, pointer.current.y - from.at.y)
        const resolved = travelled >= commitDistance ? resolve() : null
        const planned = resolved ? latest.current.plan(from.handle, resolved) : null
        const next = planned ? resolved : null
        const same = latest.current.sameTarget ?? defaultSameTarget

        plannedRef.current = planned
        targetRef.current = next
        setTarget((current) => (same(current, next) ? current : next))
      }

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== event.pointerId) return
        pointer.current = { x: moveEvent.clientX, y: moveEvent.clientY }

        if (!active.current) {
          const from = pressed.current
          if (!from) return
          const movedX = Math.abs(moveEvent.clientX - from.at.x)
          const movedY = Math.abs(moveEvent.clientY - from.at.y)
          if (movedX <= startThreshold && movedY <= startThreshold) return

          active.current = { handle: from.handle }
          dragged.current = latest.current.getKey(from.handle)
          // Dragging across the page would otherwise sweep a text selection along.
          suppressTextSelection()
          const cursor = latest.current.cursor
          if (cursor) releaseCursor.current = holdCursor(cursor, event.pointerId)
          const autoScroll = latest.current.autoScroll
          if (autoScroll && autoScrollTimer.current === null) {
            autoScrollTimer.current = setInterval(autoScrollTick, autoScroll.intervalMs ?? 50)
          }
          setHandle(from.handle)
        }

        placeGhost()
        syncTarget()
      }

      // Scrolling moves the rows. Re-resolve the target on scroll.
      const onScroll = () => {
        if (active.current) syncTarget()
      }

      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== event.pointerId) return

        const drag = active.current
        const planned = plannedRef.current
        const { onDrop } = latest.current
        finish()
        expireSuppression()

        if (drag && planned) onDrop(planned)
      }

      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== event.pointerId) return
        finish()
        expireSuppression()
      }

      // A drag owns the keyboard so app shortcuts cannot run.
      // Escape leaves dragged set so the trailing click is still swallowed.
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (!active.current) return
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        if (keyEvent.key === "Escape") {
          finish()
          expireSuppressionAfterEscape()
        }
      }

      // Blocks the context menu during a drag because it would cover the ghost.
      const onContextMenu = (menuEvent: Event) => {
        if (active.current) menuEvent.preventDefault()
      }

      window.addEventListener("pointermove", onMove)
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onCancel)
      window.addEventListener("keydown", onKeyDown, true)
      window.addEventListener("contextmenu", onContextMenu, true)
      window.addEventListener("scroll", onScroll, true)

      teardown.current = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onCancel)
        window.removeEventListener("keydown", onKeyDown, true)
        window.removeEventListener("contextmenu", onContextMenu, true)
        window.removeEventListener("scroll", onScroll, true)
      }
    },
    [finish, placeGhost, autoScrollTick, expireSuppression, expireSuppressionAfterEscape],
  )

  const suppressClick = useCallback((key: string) => {
    if (dragged.current !== key) return false
    dragged.current = null
    return true
  }, [])

  return {
    handle,
    target,
    sourceKey: handle ? options.getKey(handle) : null,
    ghostRef,
    placeGhost,
    press,
    suppressClick,
  }
}
