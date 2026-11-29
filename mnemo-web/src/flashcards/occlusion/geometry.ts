import type { OcclusionMask } from "../facts/occlusion"

export interface Size {
  w: number
  h: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface View {
  scale: number
  cx: number
  cy: number
}

export const FIT_VIEW: View = { scale: 1, cx: 0.5, cy: 0.5 }
export const MAX_SCALE = 4
export const ZOOM_STEP = 2

export const BADGE_DENSE_COUNT = 15
export const BADGE_MIN_HEIGHT = 20
export const BADGE_DENSE_ZOOM = 2

export const DRAG_THRESHOLD = 4

const GLYPH_MIN = 9
const GLYPH_MAX = 19
const GLYPH_RATIO = 0.6

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function maskBox(mask: Pick<OcclusionMask, "x" | "y" | "w" | "h">): Box {
  return { x: mask.x, y: mask.y, w: mask.w, h: mask.h }
}

export function polygonPoints(points: readonly (readonly [number, number])[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(" ")
}

export function fitSize(natural: Size, room: Size): Size {
  if (natural.w <= 0 || natural.h <= 0 || room.w <= 0 || room.h <= 0) return { w: 0, h: 0 }
  const ratio = Math.min(room.w / natural.w, room.h / natural.h)
  return { w: Math.round(natural.w * ratio), h: Math.round(natural.h * ratio) }
}

// The editor passes a lower minScale to zoom out past fit.
export function clampScale(scale: number, maxScale = MAX_SCALE, minScale = 1): number {
  return clamp(scale, minScale, maxScale)
}

export function clampView(view: View, box: Size, fitted: Size, maxScale = MAX_SCALE, minScale = 1): View {
  const scale = clampScale(view.scale, maxScale, minScale)
  const iw = fitted.w * scale
  const ih = fitted.h * scale
  const axis = (center: number, image: number, room: number) =>
    image <= room || image <= 0 ? 0.5 : clamp(center, room / 2 / image, 1 - room / 2 / image)
  return { scale, cx: axis(view.cx, iw, box.w), cy: axis(view.cy, ih, box.h) }
}

export function viewFrame(view: View, box: Size, fitted: Size, maxScale = MAX_SCALE, minScale = 1): Box {
  const { scale, cx, cy } = clampView(view, box, fitted, maxScale, minScale)
  const w = fitted.w * scale
  const h = fitted.h * scale
  const place = (center: number, image: number, room: number) =>
    image <= room ? (room - image) / 2 : clamp(room / 2 - center * image, room - image, 0)
  return { x: Math.round(place(cx, w, box.w)), y: Math.round(place(cy, h, box.h)), w: Math.round(w), h: Math.round(h) }
}

export function centerOfMasks(masks: readonly Pick<OcclusionMask, "x" | "y" | "w" | "h">[]): { cx: number; cy: number } {
  if (masks.length === 0) return { cx: 0.5, cy: 0.5 }
  const left = Math.min(...masks.map((mask) => mask.x))
  const top = Math.min(...masks.map((mask) => mask.y))
  const right = Math.max(...masks.map((mask) => mask.x + mask.w))
  const bottom = Math.max(...masks.map((mask) => mask.y + mask.h))
  return { cx: (left + right) / 2, cy: (top + bottom) / 2 }
}

export function zoomOnto(scale: number, center: { cx: number; cy: number }, box: Size, fitted: Size, maxScale = MAX_SCALE, minScale = 1): View {
  return clampView({ scale, ...center }, box, fitted, maxScale, minScale)
}

export function zoomAt(
  view: View,
  factor: number,
  anchor: { x: number; y: number },
  box: Size,
  fitted: Size,
  maxScale = MAX_SCALE,
  minScale = 1,
): View {
  const before = viewFrame(view, box, fitted, maxScale, minScale)
  const scale = clampScale(view.scale * factor, maxScale, minScale)
  if (before.w <= 0 || before.h <= 0) return clampView({ ...view, scale }, box, fitted, maxScale, minScale)

  const u = (anchor.x - before.x) / before.w
  const v = (anchor.y - before.y) / before.h
  const w = fitted.w * scale
  const h = fitted.h * scale
  const next = { scale, cx: (box.w / 2 - (anchor.x - u * w)) / w, cy: (box.h / 2 - (anchor.y - v * h)) / h }
  return clampView(next, box, fitted, maxScale, minScale)
}

export function panBy(view: View, dx: number, dy: number, box: Size, fitted: Size, maxScale = MAX_SCALE, minScale = 1): View {
  const w = fitted.w * view.scale
  const h = fitted.h * view.scale
  if (w <= 0 || h <= 0) return view
  return clampView({ scale: view.scale, cx: view.cx - dx / w, cy: view.cy - dy / h }, box, fitted, maxScale, minScale)
}

export function glyphSize(maskHeightPx: number): number {
  return Math.round(clamp(maskHeightPx * GLYPH_RATIO, GLYPH_MIN, GLYPH_MAX))
}

export interface BadgeInput {
  maskCount: number
  maskHeightPx: number
  selected: boolean
  grouped: boolean
  hovered: boolean
  zoom: number
}

export function badgeVisible(input: BadgeInput): boolean {
  if (input.maskHeightPx < BADGE_MIN_HEIGHT) return false
  if (input.maskCount <= BADGE_DENSE_COUNT) return true
  return input.selected || input.grouped || input.hovered || input.zoom >= BADGE_DENSE_ZOOM
}
