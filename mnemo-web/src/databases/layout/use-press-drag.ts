/**
 * Follows a pointer from its press to its release. The press becomes a drag after a few pixels. Touch has to
 * hold still first because an early move is a scroll. The listeners are on the window so the pressed element
 * can unmount during a drag.
 */

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react"

import { DRAG_THRESHOLD } from "../table/escape-watch"
import { holdTouchScroll, TOUCH_HOLD_MS } from "./touch-hold"

/** Where the pointer is in the window. */
export interface Point {
  readonly x: number
  readonly y: number
}

export interface PressDragHandlers {
  onStart?: () => void
  onMove: (at: Point) => void
  /** Called on every frame of a drag. */
  onFrame: (at: Point) => void
  /** Called once for every press. A click is a release without a drag. */
  onEnd: (how: "drop" | "click" | "cancel", at: Point) => void
}

/**
 * The returned function starts to follow a press. A press that is still being followed is cancelled first. During
 * a touch drag other fingers are ignored.
 */
export function usePressDrag(): (press: ReactPointerEvent, handlers: PressDragHandlers) => void {
  const stop = useRef<(() => void) | null>(null)
  const dragging = useRef(false)

  useEffect(() => () => stop.current?.(), [])

  return useCallback((press, { onStart, onMove, onFrame, onEnd }) => {
    const touch = press.pointerType === "touch"
    if (touch && dragging.current) return
    stop.current?.()
    const { clientX: startX, clientY: startY } = press
    let at: Point = { x: startX, y: startY }
    let started = false
    let armed = !touch
    let frame = 0
    let release: (() => void) | null = null
    const hold = touch
      ? window.setTimeout(() => {
          armed = true
          release = holdTouchScroll()
        }, TOUCH_HOLD_MS)
      : undefined

    const tick = () => {
      onFrame(at)
      frame = requestAnimationFrame(tick)
    }

    const finish = (how: "drop" | "click" | "cancel") => {
      dragging.current = false
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("blur", cancel)
      cancelAnimationFrame(frame)
      window.clearTimeout(hold)
      release?.()
      document.body.style.userSelect = ""
      stop.current = null
      onEnd(how, at)
    }
    const cancel = () => finish("cancel")

    const onPointerMove = (move: PointerEvent) => {
      if (move.pointerId !== press.pointerId) return
      // The button was released without a pointerup, for example outside the window.
      if (started && (move.buttons & 1) === 0) {
        cancel()
        return
      }
      at = { x: move.clientX, y: move.clientY }
      if (!started) {
        if (Math.hypot(at.x - startX, at.y - startY) < DRAG_THRESHOLD) return
        if (!armed) {
          cancel()
          return
        }
        started = true
        dragging.current = true
        document.body.style.userSelect = "none"
        onStart?.()
        frame = requestAnimationFrame(tick)
      }
      onMove(at)
    }
    const onPointerUp = (up: PointerEvent) => {
      if (up.pointerId === press.pointerId) finish(started ? "drop" : "click")
    }
    const onPointerCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === press.pointerId) cancel()
    }
    // Use capture and stop the event. Otherwise Escape also closes the side peek.
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !started) return
      key.preventDefault()
      key.stopPropagation()
      cancel()
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("blur", cancel)
    stop.current = cancel
  }, [])
}
