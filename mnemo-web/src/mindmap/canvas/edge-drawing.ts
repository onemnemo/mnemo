import type { SceneEdge } from '../model/scene'
import { capInset, hasCap, type CapDraw } from '../scene/cap-geometry'
import { trimCubic, trimPolyline } from '../scene/stroke-trim'
import {
  anchorsFor,
  branchShape,
  capsOf,
  edgeShape,
  railsFor,
  strokeToPathData,
  type EdgeStroke,
} from './edge-paths'
import { strokeStyleFor } from './edge-style'

export interface EdgeDrawing {
  readonly stroke: EdgeStroke | null
  readonly caps: readonly CapDraw[]
  readonly width: number
}

const NO_CAPS: readonly CapDraw[] = []

// Widths come from the projector so every substrate draws the same edge.
export function strokeFor(edge: SceneEdge, anchors: ReturnType<typeof anchorsFor>): EdgeStroke {
  const stroke = baseStrokeFor(edge, anchors)
  return edge.lineStyle === 'double' ? railsFor(stroke, doubleSeparation(strokeStyleFor(edge).width)) : stroke
}

export function drawingPathData(stroke: EdgeStroke | null): string {
  return stroke ? strokeToPathData(stroke) : ''
}

export function drawingFor(edge: SceneEdge, anchors: ReturnType<typeof anchorsFor>): EdgeDrawing {
  const { stroke, caps, width } = centreDrawing(edge, anchors)
  return {
    stroke: stroke && edge.lineStyle === 'double' ? railsFor(stroke, doubleSeparation(width)) : stroke,
    caps,
    width,
  }
}

export function centreStrokeFor(edge: SceneEdge, anchors: ReturnType<typeof anchorsFor>): EdgeStroke | null {
  return centreDrawing(edge, anchors).stroke
}

function centreDrawing(edge: SceneEdge, anchors: ReturnType<typeof anchorsFor>): EdgeDrawing {
  const width = strokeStyleFor(edge).width
  const base = baseStrokeFor(edge, anchors)
  const caps = capsFor(base, edge)
  // Trim before the rails are offset. Both rails of a double line then stop at the same base.
  const stroke = caps.length > 0 ? trimStroke(base, capInset(edge.startCap, width), capInset(edge.endCap, width)) : base
  return { stroke, caps, width }
}

function baseStrokeFor(edge: SceneEdge, anchors: ReturnType<typeof anchorsFor>): EdgeStroke {
  const routing = edge.routing ?? 'curve'
  return edge.fromWidth !== undefined && edge.toWidth !== undefined
    ? branchShape(routing, anchors, edge.fromWidth, edge.toWidth).stroke
    : edgeShape(routing, anchors).stroke
}

function doubleSeparation(width: number): number {
  return width * 2
}

function capsFor(stroke: EdgeStroke, edge: SceneEdge): readonly CapDraw[] {
  const wantsStart = hasCap(edge.startCap)
  const wantsEnd = hasCap(edge.endCap)
  if (!wantsStart && !wantsEnd) return NO_CAPS

  const ends = capsOf(stroke)
  if (!ends) return NO_CAPS

  const caps: CapDraw[] = []
  if (hasCap(edge.startCap)) caps.push({ kind: edge.startCap, ...ends.start })
  if (hasCap(edge.endCap)) caps.push({ kind: edge.endCap, ...ends.end })
  return caps
}

export function trimStroke(stroke: EdgeStroke, fromStart: number, fromEnd: number): EdgeStroke | null {
  if (stroke.kind === 'cubic') {
    const curve = trimCubic(stroke, fromStart, fromEnd)
    return curve && { kind: 'cubic', ...curve }
  }
  if (stroke.kind === 'polyline') {
    const points = trimPolyline(stroke.points, fromStart, fromEnd)
    return points && { kind: 'polyline', points }
  }
  return stroke
}
