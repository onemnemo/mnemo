import { memo } from "react"

import { cn } from "@/lib/utils"

import { boxOf, anchorsFor, edgeShape, isFilled } from "./edge-paths"
import { drawingFor, drawingPathData } from "./edge-drawing"
import { dashAttribute, strokeStyleFor } from "./edge-style"
import { capsPathData } from "../scene/cap-geometry"
import type { Scene, SceneEdge, SceneElement } from "../model/scene"
import { useFieldFlush } from "./useFieldFlush"

export const MindmapEdgeLayer = memo(function MindmapEdgeLayer({
  scene,
  cameraRef,
}: {
  scene: Scene
  cameraRef: (group: SVGGElement | null) => void
}) {
  const boxes = new Map<string, SceneElement>()
  for (const element of scene.elements) {
    boxes.set(element.id, element)
  }

  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
      <g ref={cameraRef}>
        {scene.edges.map((edge) => {
          const from = boxes.get(edge.fromId)
          const to = boxes.get(edge.toId)
          if (!from || !to) {
            return null
          }
          return <EdgePath key={edge.id} edge={edge} from={from} to={to} />
        })}
      </g>
    </svg>
  )
})

function EdgePath({ edge, from, to }: { edge: SceneEdge; from: SceneElement; to: SceneElement }) {
  const { stroke, caps, width } = drawingFor(edge, anchorsFor(boxOf(from), boxOf(to)))
  const style = strokeStyleFor(edge)
  const filled = stroke !== null && isFilled(stroke)

  return (
    <>
      <path
        data-mm-edge={edge.id}
        d={drawingPathData(stroke)}
        // A ribbon is filled since stroking it would outline it.
        fill={filled ? style.color : "none"}
        stroke={filled ? "none" : style.color}
        strokeWidth={filled ? undefined : style.width}
        strokeDasharray={filled ? undefined : dashAttribute(style.dash)}
        strokeLinecap="round"
      />
      {caps.length > 0 ? (
        <path data-mm-edge-caps={edge.id} d={capsPathData(caps, width)} style={{ fill: style.color }} />
      ) : null}
    </>
  )
}

export const MindmapEdgeLabels = memo(function MindmapEdgeLabels({
  scene,
  editingId,
  onEditEnd,
}: {
  scene: Scene
  editingId?: string | null
  onEditEnd?: (id: string, text: string | null) => void | Promise<unknown>
}) {
  const boxes = new Map<string, SceneElement>()
  for (const element of scene.elements) {
    boxes.set(element.id, element)
  }

  return (
    <>
      {scene.edges.map((edge) => {
        const from = boxes.get(edge.fromId)
        const to = boxes.get(edge.toId)
        if (!from || !to) {
          return null
        }
        const editing = edge.id === editingId
        if (!edge.label && !editing) {
          return null
        }

        const at = edgeShape(edge.routing ?? "curve", anchorsFor(boxOf(from), boxOf(to))).label
        const place = { transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }

        return editing ? (
          <EdgeLabelEditor key={edge.id} edge={edge} place={place} onEditEnd={onEditEnd} />
        ) : (
          <span
            key={edge.id}
            data-mm-edge-label={edge.id}
            className={LABEL_PILL}
            style={place}
          >
            {edge.label}
          </span>
        )
      })}
    </>
  )
})

const LABEL_PILL =
  "absolute left-0 top-0 whitespace-nowrap rounded-full bg-canvas px-1.5 text-[10.5px] leading-[16px] text-ink-2 shadow-[0_0_0_1px_var(--line-soft)]"

// The text width excludes pill padding and ring.
const LABEL_FIELD_CHROME = 14

let labelMeasure: CanvasRenderingContext2D | null | undefined

// Measured in JS since only Chromium supports field-sizing and WebKit scrolls a fixed-width field.
function fitLabelField(field: HTMLInputElement): void {
  if (labelMeasure === undefined) {
    labelMeasure = document.createElement("canvas").getContext("2d") ?? null
  }
  if (!labelMeasure) return
  const style = getComputedStyle(field)
  // Firefox leaves the shorthand empty. It is rebuilt from the parts there.
  labelMeasure.font = style.font || `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const text = field.value || field.placeholder
  field.style.width = `${Math.ceil(labelMeasure.measureText(text).width) + LABEL_FIELD_CHROME}px`
}

function EdgeLabelEditor({
  edge,
  place,
  onEditEnd,
}: {
  edge: SceneEdge
  place: { transform: string }
  onEditEnd?: (id: string, text: string | null) => void | Promise<unknown>
}) {
  const { finish, track } = useFieldFlush(edge.label ?? "", (value) => onEditEnd?.(edge.id, value))

  return (
    <input
      data-mm-edge-label={edge.id}
      ref={(node) => {
        if (!node) return
        fitLabelField(node)
        node.focus({ preventScroll: true })
        node.select()
      }}
      defaultValue={edge.label ?? ""}
      spellCheck={false}
      // Overrides the pane's select-none so the caret can select what it edits.
      className={cn(LABEL_PILL, "w-[56px] min-w-[56px] select-text text-ink outline-none")}
      style={place}
      onChange={(event) => {
        fitLabelField(event.currentTarget)
        track(event.currentTarget.value)
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // A composing Enter confirms the IME candidate so it must be left alone.
          if (event.nativeEvent.isComposing) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          finish(event.currentTarget.value)
          return
        }
        if (event.key === "Escape") {
          event.stopPropagation()
          finish(null)
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
      // Stops the canvas from clearing the selection and unmounting the field.
      onPointerDown={(event) => event.stopPropagation()}
    />
  )
}
