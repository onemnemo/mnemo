import type { SceneEdge } from '../model/scene'
import type { Viewport } from '../model/scene'
import { arrowCapPoints, dotRadius, type CapDraw } from '../scene/cap-geometry'
import { drawingFor, type EdgeDrawing } from './edge-drawing'
import { anchorsFor, type ElementBox } from './edge-paths'
import { strokeStyleFor, type EdgeStrokeStyle } from './edge-style'

// Structural so a test can pass a recording fake because jsdom has no 2D context.
export interface EdgeCanvasContext {
  // Typed loosely so a live CanvasRenderingContext2D still satisfies it.
  strokeStyle: string | CanvasGradient | CanvasPattern
  fillStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  clearRect(x: number, y: number, width: number, height: number): void
  setLineDash(segments: number[]): void
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void
  closePath(): void
  stroke(): void
  fill(): void
}

export interface EdgeCanvasSurface {
  width: number
  height: number
}

export interface EdgeCanvasDeps {
  readonly canvas: EdgeCanvasSurface
  readonly context: EdgeCanvasContext
  readonly edges: readonly SceneEdge[]
  /** Read live so a redraw mid-drag follows the moved elements. */
  boxOf(elementId: string): ElementBox | undefined
  resolveColor?(color: string): string
}

export interface EdgeCanvasRenderer {
  resize(width: number, height: number, dpr: number): void
  invalidate(edgeIds: Iterable<string>): void
  invalidateAll(): void
  invalidateStyles(): void
  /** Edges with a missing id or endpoint are skipped. */
  draw(viewport: Viewport, visibleEdgeIds: Iterable<string>): number
  dispose(): void
}

const NO_DASH: number[] = []
const NO_NUMBERS: readonly number[] = []

// Plain numbers avoid allocating on every frame.
interface CachedStroke {
  readonly kind: 'cubic' | 'polyline' | 'ribbon' | 'rails'
  readonly sx: number
  readonly sy: number
  readonly rest: readonly number[]
  readonly runs?: readonly (readonly number[])[]
  readonly caps: readonly CapDraw[]
}

function cacheStroke({ stroke, caps }: EdgeDrawing): CachedStroke {
  if (stroke === null) return { kind: 'rails', sx: 0, sy: 0, rest: NO_NUMBERS, runs: [], caps }

  if (stroke.kind === 'cubic') {
    return {
      kind: 'cubic',
      sx: stroke.sx,
      sy: stroke.sy,
      rest: [stroke.c1x, stroke.c1y, stroke.c2x, stroke.c2y, stroke.tx, stroke.ty],
      caps,
    }
  }

  if (stroke.kind === 'rails') {
    const runs = stroke.rails.map((rail) => {
      const flat: number[] = []
      for (const point of rail) flat.push(point.x, point.y)
      return flat
    })
    return { kind: 'rails', sx: 0, sy: 0, rest: NO_NUMBERS, runs, caps }
  }

  if (stroke.kind === 'ribbon') {
    const [o0, o1, o2, o3] = stroke.outbound
    const [i0, i1, i2, i3] = stroke.inbound
    return {
      kind: 'ribbon',
      sx: o0.x,
      sy: o0.y,
      rest: [o1.x, o1.y, o2.x, o2.y, o3.x, o3.y, i0.x, i0.y, i1.x, i1.y, i2.x, i2.y, i3.x, i3.y],
      caps,
    }
  }

  const points = stroke.points
  const rest: number[] = []
  for (let i = 1; i < points.length; i++) rest.push(points[i].x, points[i].y)
  return { kind: 'polyline', sx: points[0].x, sy: points[0].y, rest, caps }
}

function traceCap(context: EdgeCanvasContext, cap: CapDraw, width: number): void {
  if (cap.kind === 'dot') {
    // Four bezier segments because the context has no arc().
    const r = dotRadius(width)
    const k = r * 0.5523
    context.moveTo(cap.x + r, cap.y)
    context.bezierCurveTo(cap.x + r, cap.y + k, cap.x + k, cap.y + r, cap.x, cap.y + r)
    context.bezierCurveTo(cap.x - k, cap.y + r, cap.x - r, cap.y + k, cap.x - r, cap.y)
    context.bezierCurveTo(cap.x - r, cap.y - k, cap.x - k, cap.y - r, cap.x, cap.y - r)
    context.bezierCurveTo(cap.x + k, cap.y - r, cap.x + r, cap.y - k, cap.x + r, cap.y)
    context.closePath()
    return
  }

  const [left, tip, right] = arrowCapPoints(cap, width)
  context.moveTo(tip.x, tip.y)
  context.lineTo(right.x, right.y)
  context.lineTo(left.x, left.y)
  context.closePath()
}

function traceCached(context: EdgeCanvasContext, cached: CachedStroke): void {
  if (cached.kind === 'rails') {
    for (const run of cached.runs ?? []) {
      if (run.length < 4) continue
      context.moveTo(run[0], run[1])
      for (let i = 2; i < run.length; i += 2) context.lineTo(run[i], run[i + 1])
    }
    return
  }

  context.moveTo(cached.sx, cached.sy)
  const rest = cached.rest

  if (cached.kind === 'cubic') {
    context.bezierCurveTo(rest[0], rest[1], rest[2], rest[3], rest[4], rest[5])
    return
  }

  if (cached.kind === 'ribbon') {
    context.bezierCurveTo(rest[0], rest[1], rest[2], rest[3], rest[4], rest[5])
    context.lineTo(rest[6], rest[7])
    context.bezierCurveTo(rest[8], rest[9], rest[10], rest[11], rest[12], rest[13])
    // Closed so the fill does not draw a wedge across the ribbon mouth.
    context.closePath()
    return
  }

  for (let i = 0; i < rest.length; i += 2) context.lineTo(rest[i], rest[i + 1])
}

export function createEdgeCanvasRenderer(deps: EdgeCanvasDeps): EdgeCanvasRenderer {
  const { canvas, context, boxOf } = deps
  const paint = deps.resolveColor ?? ((color: string) => color)

  const byId = new Map<string, SceneEdge>()
  for (const edge of deps.edges) byId.set(edge.id, edge)

  let cssWidth = 0
  let cssHeight = 0
  let ratio = 1

  const strokes = new Map<string, CachedStroke>()
  // strokeStyleFor allocates on every call. Styles are cached.
  const styles = new Map<string, EdgeStrokeStyle>()
  const pendingCaps: Array<{ cap: CapDraw; style: EdgeStrokeStyle }> = []

  return {
    resize(width, height, dpr) {
      // Assigning width or height clears the canvas. The early return matters.
      if (width === cssWidth && height === cssHeight && dpr === ratio) return
      cssWidth = width
      cssHeight = height
      ratio = dpr
      canvas.width = Math.max(1, Math.round(width * dpr))
      canvas.height = Math.max(1, Math.round(height * dpr))
    },

    invalidate(edgeIds) {
      for (const id of edgeIds) strokes.delete(id)
    },

    invalidateAll() {
      strokes.clear()
    },

    invalidateStyles() {
      styles.clear()
    },

    draw(viewport, visibleEdgeIds) {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)

      const scale = viewport.zoom * ratio
      context.setTransform(scale, 0, 0, scale, -viewport.x * scale, -viewport.y * scale)

      // Transforming points in JavaScript would draw hairlines at low zoom.
      let applied: EdgeStrokeStyle | null = null
      // A ribbon is filled. Switching between fill and stroke must flush the batch first.
      let open: 'stroke' | 'fill' | null = null
      const flush = (): void => {
        if (open === 'stroke') context.stroke()
        else if (open === 'fill') context.fill()
        open = null
      }

      pendingCaps.length = 0
      const drawCaps = (): void => {
        if (pendingCaps.length === 0) return
        let color: string | null = null
        let started = false
        for (const { cap, style } of pendingCaps) {
          if (color !== style.color) {
            if (started) context.fill()
            context.fillStyle = style.color
            context.beginPath()
            color = style.color
            started = true
          }
          traceCap(context, cap, style.width)
        }
        if (started) context.fill()
        applied = null
      }

      let drawn = 0
      for (const edgeId of visibleEdgeIds) {
        const edge = byId.get(edgeId)
        if (!edge) continue

        let cached = strokes.get(edgeId)
        if (cached === undefined) {
          const from = boxOf(edge.fromId)
          const to = boxOf(edge.toId)
          if (!from || !to) continue
          cached = cacheStroke(drawingFor(edge, anchorsFor(from, to)))
          strokes.set(edgeId, cached)
        }
        drawn += 1

        let style = styles.get(edgeId)
        if (style === undefined) {
          const resolved = strokeStyleFor(edge)
          const color = paint(resolved.color)
          style = color === resolved.color ? resolved : { ...resolved, color }
          styles.set(edgeId, style)
        }
        const wants = cached.kind === 'ribbon' ? 'fill' : 'stroke'
        if (
          applied === null ||
          open !== wants ||
          style.color !== applied.color ||
          style.width !== applied.width ||
          style.dash !== applied.dash
        ) {
          flush()
          if (wants === 'fill') {
            context.fillStyle = style.color
          } else {
            context.strokeStyle = style.color
            context.lineWidth = style.width
            context.setLineDash(style.dash ?? NO_DASH)
          }
          applied = style
        }

        if (open === null) {
          context.beginPath()
          open = wants
        }
        traceCached(context, cached)

        if (cached.caps.length > 0) {
          for (const cap of cached.caps) pendingCaps.push({ cap, style })
        }
      }

      flush()
      drawCaps()
      return drawn
    },

    dispose() {
      strokes.clear()
      styles.clear()
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
    },
  }
}
