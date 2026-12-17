import { clamp, type ImageCrop } from "./geometry"

/** Fractions of the source image, 0 to 1 on each axis. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"

export const CORNERS: readonly Handle[] = ["nw", "ne", "sw", "se"]
export const EDGES: readonly Handle[] = ["n", "e", "s", "w"]

/** The smallest frame side, as a fraction of the image's shorter side. */
const MIN_SIDE = 0.05

/** Older crops may be smaller than a drag can make. Reading one back only guards against zero. */
const MIN_FLOOR = 1e-4

export const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 }

// The shown shape of a rect is w * ratio / h, where ratio is the source's width over its height.
export function shapeOf(rect: Rect, ratio: number): number {
  return (rect.w * ratio) / rect.h
}

/** The largest centred frame of the given shape. A null shape is the whole image. */
export function fitRect(ratio: number, shape: number | null): Rect {
  if (shape == null || !(shape > 0) || !(ratio > 0)) return WHOLE
  if (shape > ratio) {
    const h = ratio / shape
    return { x: 0, y: (1 - h) / 2, w: 1, h }
  }
  const w = shape / ratio
  return { x: (1 - w) / 2, y: 0, w, h: 1 }
}

/** Keeps the centre and as much of the size as the new shape allows. */
export function reshape(rect: Rect, ratio: number, shape: number | null): Rect {
  if (shape == null) return rect
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  let w = rect.w
  let h = (w * ratio) / shape
  if (h > rect.h) {
    h = rect.h
    w = (h * shape) / ratio
  }
  const fit = fitRect(ratio, shape)
  w = Math.min(w, fit.w)
  h = Math.min(h, fit.h)
  return {
    x: clamp(cx - w / 2, 0, 1 - w),
    y: clamp(cy - h / 2, 0, 1 - h),
    w,
    h,
  }
}

export function moveRect(rect: Rect, dx: number, dy: number): Rect {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, 1 - rect.w),
    y: clamp(rect.y + dy, 0, 1 - rect.h),
  }
}

function minSides(ratio: number): { mw: number; mh: number } {
  // The minimum is the same length in image pixels on both axes.
  return ratio >= 1 ? { mw: MIN_SIDE / ratio, mh: MIN_SIDE } : { mw: MIN_SIDE, mh: MIN_SIDE * ratio }
}

/** dx and dy are the pointer's travel since the drag began, in fractions of the image. */
export function resizeRect(start: Rect, handle: Handle, dx: number, dy: number, ratio: number, shape: number | null): Rect {
  const { mw, mh } = minSides(ratio)
  let left = start.x
  let top = start.y
  let right = start.x + start.w
  let bottom = start.y + start.h

  if (shape == null) {
    if (handle.includes("w")) left = clamp(left + dx, 0, right - mw)
    if (handle.includes("e")) right = clamp(right + dx, left + mw, 1)
    if (handle.includes("n")) top = clamp(top + dy, 0, bottom - mh)
    if (handle.includes("s")) bottom = clamp(bottom + dy, top + mh, 1)
    const horizontal = handle.includes("w") || handle.includes("e")
    const vertical = handle.includes("n") || handle.includes("s")
    return {
      x: left,
      y: top,
      w: horizontal ? right - left : start.w,
      h: vertical ? bottom - top : start.h,
    }
  }

  // A fixed shape grows from the opposite corner. Edges act as the corner on their side.
  const east = handle.includes("e") || (!handle.includes("w") && !handle.includes("e"))
  const south = handle.includes("s") || (!handle.includes("n") && !handle.includes("s"))
  const anchorX = east ? left : right
  const anchorY = south ? top : bottom
  const k = ratio / shape

  const wantW = start.w + (east ? dx : -dx)
  const wantH = start.h + (south ? dy : -dy)
  // Follows the axis the pointer moved further on, measured in the frame's own shape. This lets a corner both
  // grow and shrink the frame.
  let w = Math.abs(wantW - start.w) >= Math.abs(wantH / k - start.w) ? wantW : wantH / k

  const roomW = east ? 1 - anchorX : anchorX
  const roomH = south ? 1 - anchorY : anchorY
  // The room at the anchor wins over the smallest size. The frame never leaves the picture.
  w = Math.min(Math.max(w, mw, mh / k), roomW, roomH / k)
  const h = w * k

  return {
    x: east ? anchorX : anchorX - w,
    y: south ? anchorY : anchorY - h,
    w,
    h,
  }
}

export function toImageCrop(rect: Rect, ratio: number): ImageCrop {
  return { ...rect, aspect: shapeOf(rect, ratio) }
}

export function fromImageCrop(crop: ImageCrop): Rect {
  const w = clamp(crop.w, MIN_FLOOR, 1)
  const h = clamp(crop.h, MIN_FLOOR, 1)
  return { x: clamp(crop.x, 0, 1 - w), y: clamp(crop.y, 0, 1 - h), w, h }
}

export function sameRect(a: Rect, b: Rect): boolean {
  const close = (p: number, q: number) => Math.abs(p - q) < 1e-6
  return close(a.x, b.x) && close(a.y, b.y) && close(a.w, b.w) && close(a.h, b.h)
}
