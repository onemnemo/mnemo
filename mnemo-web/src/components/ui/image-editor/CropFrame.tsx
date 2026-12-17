import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"

import { cn } from "@/lib/utils"

import { CORNERS, EDGES, moveRect, resizeRect, type Handle, type Rect } from "./frame"

// Room around the picture so the handles, which sit outside the frame line, stay on the stage.
const STAGE_PAD = 28

const NUDGE_STEP = 0.01
const NUDGE_STEP_LARGE = 0.1

const CURSOR: Record<Handle, string> = {
  n: "cursor-ns-resize",
  s: "cursor-ns-resize",
  e: "cursor-ew-resize",
  w: "cursor-ew-resize",
  nw: "cursor-nwse-resize",
  se: "cursor-nwse-resize",
  ne: "cursor-nesw-resize",
  sw: "cursor-nesw-resize",
}

// Hit areas are centred on the frame line so a press just outside it still lands.
const HIT: Record<Handle, string> = {
  nw: "-left-4 -top-4 size-8",
  ne: "-right-4 -top-4 size-8",
  sw: "-bottom-4 -left-4 size-8",
  se: "-bottom-4 -right-4 size-8",
  n: "-top-2.5 left-4 right-4 h-5",
  s: "-bottom-2.5 left-4 right-4 h-5",
  w: "-left-2.5 top-4 bottom-4 w-5",
  e: "-right-2.5 top-4 bottom-4 w-5",
}

// On a small frame the corners reach only a little way in, so a press inside it still moves it.
const HIT_SMALL: Partial<Record<Handle, string>> = {
  nw: "-left-4 -top-4 size-5",
  ne: "-right-4 -top-4 size-5",
  sw: "-bottom-4 -left-4 size-5",
  se: "-bottom-4 -right-4 size-5",
}
const SMALL_SIDE = 80

// Corner brackets sit just outside the frame line. Edge bars are pills centred on it.
// Both are white with a 1px dark outline, so they show on white pictures as well as dark ones.
const MARK: Record<Handle, string> = {
  nw: "left-[13px] top-[13px] size-5 border-l-[3px] border-t-[3px] border-crop-line",
  ne: "right-[13px] top-[13px] size-5 border-r-[3px] border-t-[3px] border-crop-line",
  sw: "bottom-[13px] left-[13px] size-5 border-b-[3px] border-l-[3px] border-crop-line",
  se: "bottom-[13px] right-[13px] size-5 border-b-[3px] border-r-[3px] border-crop-line",
  n: "left-1/2 top-1/2 h-1.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-crop-line",
  s: "left-1/2 top-1/2 h-1.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-crop-line",
  w: "left-1/2 top-1/2 h-10 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-crop-line",
  e: "left-1/2 top-1/2 h-10 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-crop-line",
}

type Drag = { kind: "move" | Handle; x: number; y: number; start: Rect }

export function CropFrame({
  src,
  ratio,
  natural,
  rect,
  shape,
  onRect,
  label,
  className,
}: {
  src: string
  /** The source's natural width over its natural height. */
  ratio: number
  natural: { width: number; height: number }
  rect: Rect
  /** The frame's fixed shape, or null when it is free. */
  shape: number | null
  onRect: (next: Rect) => void
  label: string
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLDivElement>(null)
  const [hostSize, setHostSize] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      setHostSize((last) => (last.width === width && last.height === height ? last : { width, height }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  const roomW = Math.max(1, hostSize.width - STAGE_PAD * 2)
  const roomH = Math.max(1, hostSize.height - STAGE_PAD * 2)
  const iw = ratio > roomW / roomH ? roomW : roomH * ratio
  const ih = iw / ratio

  function begin(kind: Drag["kind"], event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    // A press is not keyboard use, so it should not bring up the keyboard focus state.
    picture.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ kind, x: event.clientX, y: event.clientY, start: rect })
  }

  function follow(event: ReactPointerEvent<HTMLElement>) {
    if (!drag) return
    const dx = (event.clientX - drag.x) / iw
    const dy = (event.clientY - drag.y) / ih
    onRect(drag.kind === "move" ? moveRect(drag.start, dx, dy) : resizeRect(drag.start, drag.kind, dx, dy, ratio, shape))
  }

  function end() {
    setDrag(null)
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
    // Alt resizes from the bottom right corner, the way a drag on that corner would.
    const nudge = (dx: number, dy: number) => {
      event.preventDefault()
      onRect(event.altKey ? resizeRect(rect, "se", dx, dy, ratio, shape) : moveRect(rect, dx, dy))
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
    }
  }

  const small = rect.w * iw < SMALL_SIDE || rect.h * ih < SMALL_SIDE
  // An edge being dragged stays even on a small frame, since the pointer is captured on it.
  const edges = shape == null ? EDGES.filter((edge) => !small || edge === drag?.kind) : []
  const handles = [...CORNERS, ...edges]
  const outW = Math.round(rect.w * natural.width)
  const outH = Math.round(rect.h * natural.height)

  return (
    <div
      ref={host}
      className={cn("relative min-h-0 w-full flex-1 overflow-hidden rounded-lg bg-crop-stage", className)}
    >
      <div
        ref={picture}
        tabIndex={0}
        role="application"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="group absolute select-none touch-none outline-none"
        style={{ width: iw, height: ih, left: (hostSize.width - iw) / 2, top: (hostSize.height - ih) / 2 }}
      >
        <img src={src} alt="" draggable={false} className="absolute inset-0 size-full max-w-none" />

        {/* Clipped to the picture so the stage around it keeps its own colour. */}
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <span
            className="absolute shadow-[0_0_0_9999px_var(--crop-dim)]"
            style={{ left: rect.x * iw, top: rect.y * ih, width: rect.w * iw, height: rect.h * ih }}
          />
        </span>

        <div
          data-crop-frame
          onPointerDown={(event) => begin("move", event)}
          onPointerMove={follow}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          className="absolute cursor-move shadow-[0_0_0_2px_var(--crop-handle-edge),inset_0_0_0_1px_var(--crop-handle-edge)] outline outline-1 outline-crop-line group-focus-visible:outline-2"
          style={{ left: rect.x * iw, top: rect.y * ih, width: rect.w * iw, height: rect.h * ih }}
        >
          {drag && (
            <span aria-hidden className="pointer-events-none absolute inset-0">
              <i className="absolute inset-y-0 left-1/3 w-px bg-crop-grid" />
              <i className="absolute inset-y-0 left-2/3 w-px bg-crop-grid" />
              <i className="absolute inset-x-0 top-1/3 h-px bg-crop-grid" />
              <i className="absolute inset-x-0 top-2/3 h-px bg-crop-grid" />
            </span>
          )}

          {handles.map((handle) => (
            <span
              key={handle}
              data-handle={handle}
              onPointerDown={(event) => begin(handle, event)}
              onPointerMove={follow}
              onPointerUp={end}
              onPointerCancel={end}
              className={cn("absolute z-[1]", (small && HIT_SMALL[handle]) || HIT[handle], CURSOR[handle])}
            >
              <i
                aria-hidden
                className={cn(
                  "pointer-events-none absolute [filter:drop-shadow(1px_0_0_var(--crop-handle-edge))_drop-shadow(-1px_0_0_var(--crop-handle-edge))_drop-shadow(0_1px_0_var(--crop-handle-edge))_drop-shadow(0_-1px_0_var(--crop-handle-edge))]",
                  MARK[handle],
                )}
              />
            </span>
          ))}

          {drag && (
            <span
              data-crop-size
              className={cn(
                "pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm bg-tooltip-surface px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-tooltip-ink",
                // Below the frame when the stage has room for it there, otherwise just inside its bottom edge.
                (1 - rect.y - rect.h) * ih + (hostSize.height - ih) / 2 > 44 ? "top-full mt-5" : "bottom-4",
              )}
            >
              {`${String(outW)} × ${String(outH)}`}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
