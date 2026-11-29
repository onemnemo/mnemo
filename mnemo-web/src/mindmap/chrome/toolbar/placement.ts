import type { Point } from "../../model/scene"

export type DockEdge = "bottom" | "top" | "left" | "right"

export interface Size {
  readonly width: number
  readonly height: number
}

export const INLINE_MAX = 4

export const BAR_THICKNESS = 48
export const BAR_PADDING = 6
export const GRIP_LENGTH = 20
export const TOOL_STEP = 38
export const SEP_LENGTH = 13

export const DOCK_INSET = 16
export const SHELF_GAP = 8
export const SHELF_THICKNESS = 44
const SHELF_OPTION_STEP = 34
const SHELF_CAPTION = 104

const CLEARANCE_GAP = 8

export interface Placeable {
  readonly alwaysShelf?: boolean
  readonly options: readonly unknown[]
}

export function placementOf(group: Placeable): "inline" | "shelf" {
  return group.alwaysShelf || group.options.length > INLINE_MAX ? "shelf" : "inline"
}

export const isVertical = (edge: DockEdge): boolean => edge === "left" || edge === "right"

/** Options are 32 pixels wide with 2 between them and 3 of padding. */
export function inlineLength(count: number): number {
  return count * 32 + (count - 1) * 2 + 6
}

export function inlineSlot(count: number): number {
  return inlineLength(count) + 6
}

export type BarItem =
  | { readonly kind: "grip" }
  | { readonly kind: "sep" }
  | { readonly kind: "tool"; readonly id: string }
  | { readonly kind: "tray"; readonly group: string; readonly count: number }

export interface BarLayout {
  readonly offsets: readonly number[]
  readonly length: number
}

export function barLayout(items: readonly BarItem[], openInline: string | null): BarLayout {
  let at = BAR_PADDING
  const offsets = items.map((item) => {
    const start = at
    at += itemLength(item, openInline)
    return start
  })
  return { offsets, length: at + BAR_PADDING }
}

function itemLength(item: BarItem, openInline: string | null): number {
  switch (item.kind) {
    case "grip":
      return GRIP_LENGTH
    case "sep":
      return SEP_LENGTH
    case "tool":
      return TOOL_STEP
    case "tray":
      return item.group === openInline ? inlineSlot(item.count) : 0
  }
}

export function barSize(edge: DockEdge, length: number): Size {
  return isVertical(edge)
    ? { width: BAR_THICKNESS, height: length }
    : { width: length, height: BAR_THICKNESS }
}

export function shelfSize(count: number): Size {
  return { width: 8 + count * SHELF_OPTION_STEP - 2 + 11 + SHELF_CAPTION, height: SHELF_THICKNESS }
}

export function shelfPosition(edge: DockEdge, bar: Size, toolCenter: number, shelf: Size): Point {
  if (isVertical(edge)) {
    return {
      x: edge === "left" ? bar.width + SHELF_GAP : -SHELF_GAP - shelf.width,
      y: along(toolCenter, shelf.height, bar.height),
    }
  }
  return {
    x: along(toolCenter, shelf.width, bar.width),
    y: edge === "top" ? bar.height + SHELF_GAP : -SHELF_GAP - shelf.height,
  }
}

function along(center: number, length: number, room: number): number {
  if (length > room) {
    return (room - length) / 2
  }
  return Math.min(Math.max(center - length / 2, 0), room - length)
}

export function shelfTravel(edge: DockEdge): Point {
  switch (edge) {
    case "bottom":
      return { x: 0, y: 1 }
    case "top":
      return { x: 0, y: -1 }
    case "left":
      return { x: -1, y: 0 }
    case "right":
      return { x: 1, y: 0 }
  }
}

export type CornerReserve = Size

export function dockOrigin(edge: DockEdge, pane: Size, bar: Size, reserve: CornerReserve): Point {
  if (isVertical(edge)) {
    const x = edge === "left" ? DOCK_INSET : pane.width - DOCK_INSET - bar.width
    let y = (pane.height - bar.height) / 2
    if (edge === "right" && reserve.height > 0) {
      const limit = pane.height - reserve.height - CLEARANCE_GAP
      if (y + bar.height > limit && limit - bar.height >= DOCK_INSET) {
        y = limit - bar.height
      }
    }
    return { x, y }
  }
  const y = edge === "top" ? DOCK_INSET : pane.height - DOCK_INSET - bar.height
  let x = (pane.width - bar.width) / 2
  if (edge === "bottom" && reserve.width > 0) {
    const limit = pane.width - reserve.width - CLEARANCE_GAP
    if (x + bar.width > limit && limit - bar.width >= DOCK_INSET) {
      x = limit - bar.width
    }
  }
  return { x, y }
}

export function fitsEdge(edge: DockEdge, pane: Size, length: number, reserve: CornerReserve): boolean {
  switch (edge) {
    case "bottom":
      return true
    case "top":
      return length + 2 * DOCK_INSET <= pane.width
    case "left":
      return length + 2 * DOCK_INSET <= pane.height
    case "right":
      return length + 2 * DOCK_INSET + Math.max(0, reserve.height - DOCK_INSET + CLEARANCE_GAP) <= pane.height
  }
}

export function resolveEdge(edge: DockEdge, pane: Size, length: number, reserve: CornerReserve): DockEdge {
  return fitsEdge(edge, pane, length, reserve) ? edge : "bottom"
}

const EDGES: readonly DockEdge[] = ["bottom", "top", "left", "right"]

export function nearestEdge(point: Point, pane: Size, allowed: readonly DockEdge[] = EDGES): DockEdge {
  const distance: Record<DockEdge, number> = {
    bottom: pane.height - point.y,
    top: point.y,
    left: point.x,
    right: pane.width - point.x,
  }
  let best: DockEdge = "bottom"
  let bestDistance = Infinity
  for (const edge of EDGES) {
    if (allowed.includes(edge) && distance[edge] < bestDistance) {
      best = edge
      bestDistance = distance[edge]
    }
  }
  return best
}

export function edgeForArrow(key: string): DockEdge | null {
  switch (key) {
    case "ArrowDown":
      return "bottom"
    case "ArrowUp":
      return "top"
    case "ArrowLeft":
      return "left"
    case "ArrowRight":
      return "right"
    default:
      return null
  }
}

export function parseEdge(value: string): DockEdge {
  return EDGES.find((edge) => edge === value) ?? "bottom"
}

export function dockClearance(edge: DockEdge): Record<DockEdge, number> {
  const clear = { bottom: 0, top: 0, left: 0, right: 0 }
  clear[edge] = DOCK_INSET + BAR_THICKNESS + CLEARANCE_GAP
  return clear
}
