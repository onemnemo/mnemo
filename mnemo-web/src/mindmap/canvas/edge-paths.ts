import type { AnchorSide } from '../model/document'
import type { EdgeRouting, SceneElement, SceneLine } from '../model/scene'
import type { Point } from '../model/scene'
import { pointOnRotatedBoxToward } from '../scene/element-geometry'
import { heading } from '../scene/stroke-trim'

// 0.85 avoids the S-bend that 1 gives on a short hop.
const CURVE = 0.85

// Clamped on short runs so a stub does not curl into a hook.
const ELBOW = 8

// Discounts the horizontal offset so a diagonal child leaves from underneath.
const HORIZONTAL_BIAS = 0.75

export interface ElementBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  // Its presence marks a plain node. An edge meets the underline rule there.
  readonly underline?: number
  readonly rotation?: number
  readonly line?: SceneLine
}

export interface CapPlacement {
  readonly x: number
  readonly y: number
  readonly angle: number
}

// The direction follows the curve rather than the chord.
export function capsOf(stroke: EdgeStroke): { start: CapPlacement; end: CapPlacement } | null {
  if (stroke.kind === 'cubic') {
    const s = { x: stroke.sx, y: stroke.sy }
    const c1 = { x: stroke.c1x, y: stroke.c1y }
    const c2 = { x: stroke.c2x, y: stroke.c2y }
    const t = { x: stroke.tx, y: stroke.ty }
    return {
      start: capFrom(s, [c1, c2, t]),
      end: capFrom(t, [c2, c1, s]),
    }
  }

  if (stroke.kind === 'polyline') {
    return capsOfPoints(stroke.points)
  }

  // Caps sit on the centre line. A double line gets one arrowhead.
  if (stroke.kind === 'rails') {
    return capsOfPoints(centreOf(stroke.rails))
  }

  // A ribbon's taper already shows its direction so it has no caps.
  return null
}

function capFrom(end: Point, inward: readonly Point[]): CapPlacement {
  const direction = heading(end, inward)
  return { x: end.x, y: end.y, angle: Math.atan2(direction.y, direction.x) }
}

function capsOfPoints(points: readonly Point[]): { start: CapPlacement; end: CapPlacement } | null {
  if (points.length < 2) return null
  const [s0, s1] = [points[0], points[1]]
  const [t1, t0] = [points[points.length - 2], points[points.length - 1]]
  return {
    start: { x: s0.x, y: s0.y, angle: Math.atan2(s0.y - s1.y, s0.x - s1.x) },
    end: { x: t0.x, y: t0.y, angle: Math.atan2(t0.y - t1.y, t0.x - t1.x) },
  }
}

function centreOf(rails: readonly (readonly Point[])[]): readonly Point[] {
  if (rails.length === 0) return []
  const length = rails[0].length
  const centre: Point[] = []
  for (let i = 0; i < length; i++) {
    let x = 0
    let y = 0
    for (const rail of rails) {
      x += rail[i].x
      y += rail[i].y
    }
    centre.push({ x: x / rails.length, y: y / rails.length })
  }
  return centre
}

export function boxOf(element: SceneElement): ElementBox {
  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    underline: element.underline,
    rotation: element.rotation,
    line: element.line,
  }
}

export interface Anchors {
  readonly sx: number
  readonly sy: number
  readonly tx: number
  readonly ty: number
  readonly axis: 'x' | 'y'
  readonly sign: 1 | -1
}

// Plain nodes meet at their underline rule because the flat top of the text box leaves a visible seam.
function meetY(box: ElementBox, fallback: number): number {
  return box.underline === undefined ? fallback : box.y + box.height - box.underline / 2
}

function connectionPoint(box: ElementBox, side: AnchorSide, toward: Point): Point {
  if (box.line) return nearestPointOnLine(box, box.line, toward)
  if (box.rotation) return pointOnRotatedBoxToward(box, box.rotation, toward)
  switch (side) {
    case 'top':
      return { x: box.x + box.width / 2, y: meetY(box, box.y) }
    case 'right':
      return { x: box.x + box.width, y: meetY(box, box.y + box.height / 2) }
    case 'bottom':
      return { x: box.x + box.width / 2, y: meetY(box, box.y + box.height) }
    case 'left':
      return { x: box.x, y: meetY(box, box.y + box.height / 2) }
  }
}

function nearestPointOnLine(box: ElementBox, line: SceneLine, toward: Point): Point {
  const pointAt = (t: number): Point => {
    if (!line.bend) {
      return {
        x: box.x + line.start.x + (line.end.x - line.start.x) * t,
        y: box.y + line.start.y + (line.end.y - line.start.y) * t,
      }
    }
    const one = 1 - t
    return {
      x: box.x + one * one * line.start.x + 2 * one * t * line.bend.x + t * t * line.end.x,
      y: box.y + one * one * line.start.y + 2 * one * t * line.bend.y + t * t * line.end.y,
    }
  }

  let best = pointAt(0)
  let bestDistance = squaredDistance(best, toward)
  let previous = best
  for (let index = 1; index <= 32; index++) {
    const next = pointAt(index / 32)
    const candidate = nearestPointOnSegment(previous, next, toward)
    const distance = squaredDistance(candidate, toward)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
    previous = next
  }
  return best
}

function nearestPointOnSegment(start: Point, end: Point, point: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return start
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared))
  return { x: start.x + dx * t, y: start.y + dy * t }
}

function squaredDistance(a: Point, b: Point): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return dx * dx + dy * dy
}

// Both ends share one axis so an edge never leaves sideways and arrives from above.
export function anchorsFor(source: ElementBox, target: ElementBox): Anchors {
  const scx = source.x + source.width / 2
  const scy = source.y + source.height / 2
  const tcx = target.x + target.width / 2
  const tcy = target.y + target.height / 2
  const dx = tcx - scx
  const dy = tcy - scy

  if (Math.abs(dx) * HORIZONTAL_BIAS >= Math.abs(dy)) {
    const sign: 1 | -1 = dx >= 0 ? 1 : -1
    const sourcePoint = connectionPoint(source, sign > 0 ? 'right' : 'left', { x: tcx, y: tcy })
    const targetPoint = connectionPoint(target, sign > 0 ? 'left' : 'right', { x: scx, y: scy })
    return {
      sx: sourcePoint.x,
      sy: sourcePoint.y,
      tx: targetPoint.x,
      ty: targetPoint.y,
      axis: 'x',
      sign,
    }
  }

  const sign: 1 | -1 = dy >= 0 ? 1 : -1
  const sourcePoint = connectionPoint(source, sign > 0 ? 'bottom' : 'top', { x: tcx, y: tcy })
  const targetPoint = connectionPoint(target, sign > 0 ? 'top' : 'bottom', { x: scx, y: scy })
  return {
    sx: sourcePoint.x,
    sy: sourcePoint.y,
    tx: targetPoint.x,
    ty: targetPoint.y,
    axis: 'y',
    sign,
  }
}

// A ribbon is filled because a stroke has only one width.
export type EdgeStroke =
  | {
      readonly kind: 'cubic'
      readonly sx: number
      readonly sy: number
      readonly c1x: number
      readonly c1y: number
      readonly c2x: number
      readonly c2y: number
      readonly tx: number
      readonly ty: number
    }
  | { readonly kind: 'polyline'; readonly points: readonly Point[] }
  // Held as sampled points because a bezier has no exact parallel curve.
  | { readonly kind: 'rails'; readonly rails: readonly (readonly Point[])[] }
  | {
      readonly kind: 'ribbon'
      readonly outbound: readonly [Point, Point, Point, Point]
      readonly inbound: readonly [Point, Point, Point, Point]
    }

export interface EdgeShape {
  readonly stroke: EdgeStroke
  readonly label: Point
}

function controls(a: Anchors, curve: number): [Point, Point] {
  const k = 0.5 * curve
  if (a.axis === 'x') {
    const d = (a.tx - a.sx) * k
    return [
      { x: a.sx + d, y: a.sy },
      { x: a.tx - d, y: a.ty },
    ]
  }
  const d = (a.ty - a.sy) * k
  return [
    { x: a.sx, y: a.sy + d },
    { x: a.tx, y: a.ty - d },
  ]
}

function cubicMidpoint(a: Anchors, c1: Point, c2: Point): Point {
  return {
    x: (a.sx + 3 * c1.x + 3 * c2.x + a.tx) / 8,
    y: (a.sy + 3 * c1.y + 3 * c2.y + a.ty) / 8,
  }
}

function curved(a: Anchors, curve: number): EdgeShape {
  const [c1, c2] = controls(a, curve)
  return {
    stroke: {
      kind: 'cubic',
      sx: a.sx,
      sy: a.sy,
      c1x: c1.x,
      c1y: c1.y,
      c2x: c2.x,
      c2y: c2.y,
      tx: a.tx,
      ty: a.ty,
    },
    label: cubicMidpoint(a, c1, c2),
  }
}

function straight(a: Anchors): EdgeShape {
  return {
    stroke: {
      kind: 'polyline',
      points: [
        { x: a.sx, y: a.sy },
        { x: a.tx, y: a.ty },
      ],
    },
    label: { x: (a.sx + a.tx) / 2, y: (a.sy + a.ty) / 2 },
  }
}

function orthogonal(a: Anchors): EdgeShape {
  const horizontal = a.axis === 'x'
  const mid = horizontal ? (a.sx + a.tx) / 2 : (a.sy + a.ty) / 2

  if (horizontal ? Math.abs(a.sy - a.ty) < 0.5 : Math.abs(a.sx - a.tx) < 0.5) {
    return straight(a)
  }

  const points: Point[] = horizontal
    ? [
        { x: a.sx, y: a.sy },
        { x: mid, y: a.sy },
        { x: mid, y: a.ty },
        { x: a.tx, y: a.ty },
      ]
    : [
        { x: a.sx, y: a.sy },
        { x: a.sx, y: mid },
        { x: a.tx, y: mid },
        { x: a.tx, y: a.ty },
      ]

  return {
    stroke: { kind: 'polyline', points },
    label: horizontal ? { x: mid, y: (a.sy + a.ty) / 2 } : { x: (a.sx + a.tx) / 2, y: mid },
  }
}

// Uses the plain curve's control points so it follows the same line.
function ribbon(a: Anchors, fromWidth: number, toWidth: number, curve: number): EdgeShape {
  const [c1, c2] = controls(a, curve)
  const nx = a.axis === 'x' ? 0 : 1
  const ny = a.axis === 'x' ? 1 : 0
  const push = (p: Point, w: number): Point => ({ x: p.x + (nx * w) / 2, y: p.y + (ny * w) / 2 })

  const start = { x: a.sx, y: a.sy }
  const end = { x: a.tx, y: a.ty }

  return {
    stroke: {
      kind: 'ribbon',
      outbound: [push(start, fromWidth), push(c1, fromWidth), push(c2, toWidth), push(end, toWidth)],
      inbound: [push(end, -toWidth), push(c2, -toWidth), push(c1, -fromWidth), push(start, -fromWidth)],
    },
    label: cubicMidpoint(a, c1, c2),
  }
}

export function edgeShape(routing: EdgeRouting, a: Anchors): EdgeShape {
  if (routing === 'straight') return straight(a)
  if (routing === 'orthogonal') return orthogonal(a)
  return curved(a, CURVE)
}

// Elbows never taper since a taper looks broken at the corner.
export function branchShape(
  routing: EdgeRouting,
  a: Anchors,
  fromWidth: number,
  toWidth: number,
): EdgeShape {
  if (routing === 'orthogonal' || Math.abs(fromWidth - toWidth) < 0.01) {
    return edgeShape(routing, a)
  }
  if (routing === 'straight') {
    return ribbon(a, fromWidth, toWidth, 0)
  }
  return ribbon(a, fromWidth, toWidth, CURVE)
}

export function strokeToPathData(stroke: EdgeStroke): string {
  if (stroke.kind === 'cubic') {
    return (
      `M${stroke.sx},${stroke.sy} ` +
      `C${stroke.c1x},${stroke.c1y} ${stroke.c2x},${stroke.c2y} ${stroke.tx},${stroke.ty}`
    )
  }

  if (stroke.kind === 'ribbon') {
    const [o0, o1, o2, o3] = stroke.outbound
    const [i0, i1, i2, i3] = stroke.inbound
    return (
      `M${o0.x},${o0.y} C${o1.x},${o1.y} ${o2.x},${o2.y} ${o3.x},${o3.y} ` +
      `L${i0.x},${i0.y} C${i1.x},${i1.y} ${i2.x},${i2.y} ${i3.x},${i3.y} Z`
    )
  }

  // One path with a subpath per rail so the culler hides one node per edge.
  if (stroke.kind === 'rails') {
    return stroke.rails.map(polylineData).join(' ')
  }

  return polylineData(stroke.points)
}

function polylineData(points: readonly Point[]): string {
  const [first, ...rest] = points
  return `M${first.x},${first.y}` + rest.map((p) => ` L${p.x},${p.y}`).join('')
}

export function isFilled(stroke: EdgeStroke): boolean {
  return stroke.kind === 'ribbon'
}

const RAIL_SAMPLES = 28

// A ribbon comes back untouched because doubling a filled taper would leave a hole.
export function railsFor(stroke: EdgeStroke, separation: number): EdgeStroke {
  if (stroke.kind === 'ribbon' || stroke.kind === 'rails') {
    return stroke
  }

  const centre = stroke.kind === 'cubic' ? sampleCubic(stroke, RAIL_SAMPLES) : stroke.points
  if (centre.length < 2) {
    return stroke
  }

  const half = separation / 2
  return { kind: 'rails', rails: [offsetBy(centre, half), offsetBy(centre, -half)] }
}

function sampleCubic(
  stroke: Extract<EdgeStroke, { kind: 'cubic' }>,
  samples: number,
): readonly Point[] {
  const points: Point[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    points.push({
      x: a * stroke.sx + b * stroke.c1x + c * stroke.c2x + d * stroke.tx,
      y: a * stroke.sy + b * stroke.c1y + c * stroke.c2y + d * stroke.ty,
    })
  }
  return points
}

// Normals come from neighbouring points so rails do not pinch at a corner.
function offsetBy(points: readonly Point[], distance: number): readonly Point[] {
  const out: Point[] = []
  let nx = 0
  let ny = 0

  for (let i = 0; i < points.length; i++) {
    const before = points[Math.max(0, i - 1)]
    const after = points[Math.min(points.length - 1, i + 1)]
    const dx = after.x - before.x
    const dy = after.y - before.y
    const length = Math.hypot(dx, dy)
    if (length > 1e-6) {
      nx = -dy / length
      ny = dx / length
    }
    out.push({ x: points[i].x + nx * distance, y: points[i].y + ny * distance })
  }

  return out
}

export interface EdgeGeometry {
  readonly path: string
  readonly label: Point
}

export function edgeGeometry(routing: EdgeRouting, a: Anchors): EdgeGeometry {
  const shape = edgeShape(routing, a)
  return { path: strokeToPathData(shape.stroke), label: shape.label }
}

export const ELBOW_RADIUS = ELBOW
