import { anchorsFor, edgeShape, type ElementBox } from "../canvas/edge-paths"
import type { EdgeRouting, Point } from "../model/scene"
import { dockClearance, type DockEdge } from "./toolbar/placement"

export const BAR_LIFT = 14

export const BAR_GAP = 8

export type Clearance = Readonly<Record<DockEdge, number>>

export const FLYOUT_GAP = 7

export const FLYOUT_EDGE = 8

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Span {
  readonly top: number
  readonly bottom: number
}

// Above is skipped near the top of the pane. It would sit behind the header.
export function flyoutSide(control: Span, bounds: Span, panelHeight: number, gap = FLYOUT_GAP): "above" | "below" {
  const above = control.top - bounds.top
  if (above >= panelHeight + gap + FLYOUT_EDGE) {
    return "above"
  }
  return bounds.bottom - control.bottom > above ? "below" : "above"
}

/**
 * The floors win over the ceilings. A pane smaller than the bar still shows its top edge.
 */
export function clampBar(at: Point, bar: Size, pane: Size, clearance: Clearance = dockClearance("bottom")): Point {
  const left = clearance.left + bar.width / 2 + BAR_GAP
  const right = pane.width - clearance.right - bar.width / 2 - BAR_GAP
  const top = clearance.top + bar.height + BAR_GAP
  return {
    x: clamp(at.x, left, Math.max(left, right)),
    y: clamp(at.y - BAR_LIFT, top, Math.max(top, pane.height - clearance.bottom)),
  }
}

export function edgeAnchor(routing: EdgeRouting, from: ElementBox, to: ElementBox): Point {
  return edgeShape(routing, anchorsFor(from, to)).label
}

export interface FrameInput {
  readonly world: Point | null
  readonly toPane: (point: Point) => Point
  // A thunk because each read is a layout read.
  readonly measure: () => { readonly bar: Size; readonly pane: Size }
  readonly last: Point | null
  readonly clearance?: Clearance
  readonly scale?: number
}

export function nextPlacement(input: FrameInput): { anchor: Point; at: Point } | null {
  if (!input.world) {
    return null
  }
  const anchor = input.toPane(input.world)
  if (input.last && anchor.x === input.last.x && anchor.y === input.last.y) {
    return null
  }
  const { bar, pane } = input.measure()
  const scale = input.scale ?? 1
  const shown = { width: bar.width * scale, height: bar.height * scale }
  return { anchor, at: clampBar(anchor, shown, pane, input.clearance) }
}

export const BAR_SCALE_FLOOR = 0.7

export function barScale(zoom: number): number {
  return clamp(zoom, BAR_SCALE_FLOOR, 1)
}

export function boxesAnchor(boxes: readonly ElementBox[]): Point | null {
  if (boxes.length === 0) {
    return null
  }
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  for (const box of boxes) {
    if (box.x < left) left = box.x
    if (box.x + box.width > right) right = box.x + box.width
    if (box.y < top) top = box.y
  }
  return { x: (left + right) / 2, y: top }
}

function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value
}
