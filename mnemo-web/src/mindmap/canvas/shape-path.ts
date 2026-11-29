import type { ShapeType } from "../model/document"

// Matches the radius a card node draws.
const CORNER = 10

// Taking the bevel and lean off the height keeps them the same size however long the label is.
// The width caps stop a narrow box folding through itself.
const SHOULDER_OF_HEIGHT = 0.5
const SHOULDER_CAP_OF_WIDTH = 0.25
const SLANT_OF_HEIGHT = 0.35
const SLANT_CAP_OF_WIDTH = 1 / 3

const BLOB_TOP = 0.38
const BLOB_RIGHT = 0.34
const BLOB_BOTTOM = 0.62
const BLOB_LEFT = 0.66

// Control points stay on the box edges so the curve stays inside the box.
const BLOB_ROUNDNESS = [0.86, 0.54, 0.9, 0.62]

// Makes a new ShapeType fail to compile rather than draw nothing.
function unhandled(shape: never): never {
  throw new Error(`unhandled shape: ${String(shape)}`)
}

function n(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}

function shoulder(w: number, h: number): number {
  return Math.min(h * SHOULDER_OF_HEIGHT, w * SHOULDER_CAP_OF_WIDTH)
}

function slant(w: number, h: number): number {
  return Math.min(h * SLANT_OF_HEIGHT, w * SLANT_CAP_OF_WIDTH)
}

function rectanglePath(w: number, h: number): string {
  // Clamped. A box under two radii would otherwise have crossing arcs.
  const r = Math.min(CORNER, w / 2, h / 2)
  return (
    `M${n(r)},0 L${n(w - r)},0 A${n(r)},${n(r)} 0 0 1 ${n(w)},${n(r)} ` +
    `L${n(w)},${n(h - r)} A${n(r)},${n(r)} 0 0 1 ${n(w - r)},${n(h)} ` +
    `L${n(r)},${n(h)} A${n(r)},${n(r)} 0 0 1 0,${n(h - r)} ` +
    `L0,${n(r)} A${n(r)},${n(r)} 0 0 1 ${n(r)},0 Z`
  )
}

function ellipsePath(w: number, h: number): string {
  const rx = w / 2
  const ry = h / 2
  return `M0,${n(ry)} A${n(rx)},${n(ry)} 0 1 1 ${n(w)},${n(ry)} A${n(rx)},${n(ry)} 0 1 1 0,${n(ry)} Z`
}

function diamondPath(w: number, h: number): string {
  return `M${n(w / 2)},0 L${n(w)},${n(h / 2)} L${n(w / 2)},${n(h)} L0,${n(h / 2)} Z`
}

function hexagonPath(w: number, h: number): string {
  const s = shoulder(w, h)
  return (
    `M${n(s)},0 L${n(w - s)},0 L${n(w)},${n(h / 2)} ` +
    `L${n(w - s)},${n(h)} L${n(s)},${n(h)} L0,${n(h / 2)} Z`
  )
}

function parallelogramPath(w: number, h: number): string {
  const k = slant(w, h)
  return `M${n(k)},0 L${n(w)},0 L${n(w - k)},${n(h)} L0,${n(h)} Z`
}

function blobPath(w: number, h: number): string {
  const [tr, rb, bl, lt] = BLOB_ROUNDNESS
  const tx = w * BLOB_TOP
  const ry = h * BLOB_RIGHT
  const bx = w * BLOB_BOTTOM
  const ly = h * BLOB_LEFT

  return (
    `M${n(tx)},0 ` +
    `C${n(tx + tr * (w - tx))},0 ${n(w)},${n(ry * (1 - tr))} ${n(w)},${n(ry)} ` +
    `C${n(w)},${n(ry + rb * (h - ry))} ${n(bx + rb * (w - bx))},${n(h)} ${n(bx)},${n(h)} ` +
    `C${n(bx * (1 - bl))},${n(h)} 0,${n(ly + bl * (h - ly))} 0,${n(ly)} ` +
    `C0,${n(ly * (1 - lt))} ${n(tx * (1 - lt))},0 ${n(tx)},0 Z`
  )
}

// From bottom left to top right so a corner handle moves the nearest end.
function diagonalPath(w: number, h: number): string {
  return `M0,${n(h)} L${n(w)},0`
}

export function shapePath(shape: ShapeType, width: number, height: number): string {
  // A negative size would put coordinates outside the box. Clamp it to zero.
  const w = Math.max(0, width)
  const h = Math.max(0, height)

  switch (shape) {
    case "rectangle":
      return rectanglePath(w, h)
    case "ellipse":
      return ellipsePath(w, h)
    case "diamond":
      return diamondPath(w, h)
    case "hexagon":
      return hexagonPath(w, h)
    case "parallelogram":
      return parallelogramPath(w, h)
    case "blob":
      return blobPath(w, h)
    case "line":
    case "arrow":
      return diagonalPath(w, h)
  }

  return unhandled(shape)
}

function similarFit(fraction: number, w: number, h: number): { x: number; y: number } {
  const gap = (1 - fraction) / 2
  return { x: w * gap, y: h * gap }
}

const NO_INSET = { x: 0, y: 0 }

export function shapeTextInset(
  shape: ShapeType,
  width: number,
  height: number,
): { x: number; y: number } {
  const w = Math.max(0, width)
  const h = Math.max(0, height)
  // Every fraction below divides by a box dimension so an empty box has no interior.
  if (w <= 0 || h <= 0) {
    return { ...NO_INSET }
  }

  switch (shape) {
    case "rectangle":
      return { ...NO_INSET }
    case "ellipse":
      // An ellipse keeps the inscribed square of a circle.
      return similarFit(Math.SQRT1_2, w, h)
    case "diamond":
      return similarFit(0.5, w, h)
    case "hexagon": {
      // The top edge of the text is the tightest constraint. The bevel takes the most width there.
      const s = shoulder(w, h)
      return similarFit(w / (w + 2 * s), w, h)
    }
    case "parallelogram": {
      // The axis aligned rectangle must clear both slanted edges at once.
      const k = slant(w, h)
      return similarFit((w - k) / (w + k), w, h)
    }
    case "blob":
      // Tuned by hand because no closed form exists. Too loose puts the outline through the text.
      return similarFit(0.62, w, h)
    case "line":
    case "arrow":
      // No interior. A caption sits beside the stroke instead.
      return { ...NO_INSET }
  }

  return unhandled(shape)
}

export function isOpenShape(shape: ShapeType): boolean {
  switch (shape) {
    case "line":
    case "arrow":
      return true
    case "rectangle":
    case "ellipse":
    case "diamond":
    case "hexagon":
    case "parallelogram":
    case "blob":
      return false
  }

  return unhandled(shape)
}
