import { useEffect, useState, type RefObject } from "react"

import { cameraSignal } from "../canvas/camera-signal"
import type { CanvasRuntime } from "../canvas/runtime"
import { SCRIM_FILL, scrimPath } from "../chrome/scrim-path"
import type { Scene } from "../model/scene"
import type { MindmapFind } from "./useMindmapFind"

const RING_PAD = 5
const HOLE_PAD = 6
const RADIUS = 10

interface Mark {
  id: string
  x: number
  y: number
  w: number
  h: number
  current: boolean
}

/** Rings every match over the map, the current one hardest, and veils the rest. */
export function FindMarks({
  find,
  runtime,
  pane,
  scene,
}: {
  find: MindmapFind
  runtime: RefObject<CanvasRuntime | null>
  pane: RefObject<HTMLElement | null>
  scene: Scene | null
}) {
  const [, redraw] = useState(0)
  useEffect(() => cameraSignal.subscribe(() => redraw((n) => n + 1)), [])
  useEffect(() => redraw((n) => n + 1), [scene])
  useEffect(() => {
    const element = pane.current
    if (!element || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => redraw((n) => n + 1))
    watch.observe(element)
    return () => watch.disconnect()
  }, [pane])

  const rt = runtime.current
  const bounds = pane.current
  if (!find.open || !find.settled || find.hits.length === 0 || !rt || !bounds) return null

  const zoom = rt.viewport().zoom
  const marks: Mark[] = []
  for (const id of find.hits) {
    const box = rt.index().boxOf(id)
    if (!box) continue
    const at = rt.toPane({ x: box.x, y: box.y })
    marks.push({ id, x: at.x, y: at.y, w: box.width * zoom, h: box.height * zoom, current: id === find.currentId })
  }

  const width = bounds.clientWidth
  const height = bounds.clientHeight
  return (
    <svg aria-hidden data-find-marks width={width} height={height} className="pointer-events-none absolute left-0 top-0 z-30">
      <path
        fillRule="evenodd"
        d={scrimPath(marks.map((m) => ({ x: m.x, y: m.y, width: m.w, height: m.h })), HOLE_PAD)}
        style={{ fill: SCRIM_FILL }}
      />
      {marks.map((m) => (
        <g key={m.id}>
          {m.current ? (
            <rect
              x={m.x - RING_PAD - 2}
              y={m.y - RING_PAD - 2}
              width={m.w + 2 * (RING_PAD + 2)}
              height={m.h + 2 * (RING_PAD + 2)}
              rx={RADIUS + 2}
              fill="none"
              strokeWidth={4}
              style={{ stroke: "color-mix(in oklch, var(--accent) 22%, transparent)" }}
            />
          ) : null}
          <rect
            x={m.x - RING_PAD}
            y={m.y - RING_PAD}
            width={m.w + 2 * RING_PAD}
            height={m.h + 2 * RING_PAD}
            rx={RADIUS}
            strokeWidth={m.current ? 2 : 1.5}
            style={
              m.current
                ? { stroke: "var(--accent)", fill: "none" }
                : {
                    stroke: `color-mix(in oklch, var(--accent) 70%, transparent)`,
                    fill: "color-mix(in oklch, var(--accent) 10%, transparent)",
                  }
            }
          />
        </g>
      ))}
    </svg>
  )
}
