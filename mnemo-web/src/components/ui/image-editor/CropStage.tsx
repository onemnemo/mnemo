import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"

import { cn } from "@/lib/utils"

import { panBy, scaled, zoomAt, type Frame, type View } from "./geometry"

const MAX_FRAME_HEIGHT = 340

const WHEEL_ZOOM_RATE = 0.0022

const NUDGE_STEP = 0.01
const NUDGE_STEP_LARGE = 0.1
const KEY_ZOOM_FACTOR = 1.1

const OVERHANG_EPSILON = 0.5

export function CropStage({
  src,
  ratio,
  aspect,
  view,
  onView,
  label,
  className,
}: {
  src: string
  ratio: number
  aspect: number
  view: View
  onView: (next: View) => void
  label: string
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [hostWidth, setHostWidth] = useState(0)

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    // Observe width only because observing height as well causes a feedback loop.
    let last = 0
    const observer = new ResizeObserver(() => {
      const width = element.clientWidth
      if (width !== last) {
        last = width
        setHostWidth(width)
      }
    })
    observer.observe(element)
    setHostWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  const fw = Math.max(1, Math.min(hostWidth, MAX_FRAME_HEIGHT * aspect))
  const fh = fw / aspect
  const frame: Frame = { fw, fh, ratio }

  const { sw, sh } = scaled(frame, view.zoom)

  const drag = useRef<{ x: number; y: number } | null>(null)

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const from = drag.current
    if (!from) return
    drag.current = { x: event.clientX, y: event.clientY }
    onView(panBy(view, event.clientX - from.x, event.clientY - from.y, frame))
  }

  function onPointerUp() {
    drag.current = null
  }

  useEffect(() => {
    const element = box.current
    if (!element) return
    const frame: Frame = { fw, fh, ratio }
    const onWheel = (event: WheelEvent) => {
      // Non passive because preventDefault must stop the dialog behind from scrolling.
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const next = view.zoom * Math.exp(-event.deltaY * WHEEL_ZOOM_RATE)
      onView(zoomAt(view, next, event.clientX - rect.left, event.clientY - rect.top, frame))
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [view, fw, fh, ratio, onView])

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const frame: Frame = { fw, fh, ratio }
      const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
      const nudge = (dx: number, dy: number) => {
        event.preventDefault()
        // Mirrors panBy and must stay in step with it.
        const overhangX = sw - fw
        const overhangY = sh - fh
        onView({
          ...view,
          ox: overhangX > OVERHANG_EPSILON ? Math.min(1, Math.max(0, view.ox + dx)) : 0.5,
          oy: overhangY > OVERHANG_EPSILON ? Math.min(1, Math.max(0, view.oy + dy)) : 0.5,
        })
      }
      const zoom = (factor: number) => {
        event.preventDefault()
        onView(zoomAt(view, view.zoom * factor, fw / 2, fh / 2, frame))
      }

      switch (event.key) {
        case "ArrowLeft":
          return nudge(-step, 0)
        case "ArrowRight":
          return nudge(step, 0)
        case "ArrowUp":
          return nudge(0, -step)
        case "ArrowDown":
          return nudge(0, step)
        case "+":
        case "=":
          return zoom(KEY_ZOOM_FACTOR)
        case "-":
        case "_":
          return zoom(1 / KEY_ZOOM_FACTOR)
        case "0":
          event.preventDefault()
          return onView({ zoom: 1, ox: 0.5, oy: 0.5 })
      }
    },
    [view, onView, fw, fh, ratio, sw, sh],
  )

  const movable = sw - fw > OVERHANG_EPSILON || sh - fh > OVERHANG_EPSILON

  return (
    <div ref={host} className={cn("flex w-full items-center justify-center", className)}>
      <div
        ref={box}
        tabIndex={0}
        role="application"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        style={{ width: fw, height: fh }}
        className={cn(
          // Keep shrink-0 because the size lives in style and a squeezed box breaks the geometry.
          "relative shrink-0 select-none overflow-hidden rounded-lg bg-canvas-sunken touch-none",
          movable ? "cursor-grab active:cursor-grabbing" : "cursor-default",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        )}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={{
            width: sw,
            height: sh,
            left: -(view.ox * (sw - fw)),
            top: -(view.oy * (sh - fh)),
          }}
        />

        <span aria-hidden className="pointer-events-none absolute inset-0">
          {[
            "left-1.5 top-1.5 border-l border-t",
            "right-1.5 top-1.5 border-r border-t",
            "bottom-1.5 left-1.5 border-b border-l",
            "bottom-1.5 right-1.5 border-b border-r",
          ].map((corner) => (
            <i
              key={corner}
              className={cn(
                "absolute size-3 border-canvas/90 drop-shadow-[0_0_1px_var(--ink)]",
                corner,
              )}
            />
          ))}
        </span>
      </div>
    </div>
  )
}
