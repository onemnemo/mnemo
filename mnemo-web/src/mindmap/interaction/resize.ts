export type ResizeDir = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"

export interface ResizeBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

// Stops at this floor rather than flipping the box past its opposite edge.
export const MIN_ELEMENT_SIZE = 24

export function resizeBox(
  origin: ResizeBox,
  dir: ResizeDir,
  dx: number,
  dy: number,
  lockAspect = false,
  minSize = MIN_ELEMENT_SIZE,
): ResizeBox {
  const west = dir.endsWith("w")
  const east = dir.endsWith("e")
  const north = dir.startsWith("n")
  const south = dir.startsWith("s")

  let width = origin.width + (east ? dx : west ? -dx : 0)
  let height = origin.height + (south ? dy : north ? -dy : 0)

  if (lockAspect && (east || west) && (north || south)) {
    const scale = Math.max(
      Math.abs(width / origin.width - 1) >= Math.abs(height / origin.height - 1)
        ? width / origin.width
        : height / origin.height,
      minSize / origin.width,
      minSize / origin.height,
    )
    width = origin.width * scale
    height = origin.height * scale
  } else {
    width = Math.max(width, minSize)
    height = Math.max(height, minSize)
  }

  return {
    x: west ? origin.x + origin.width - width : origin.x,
    y: north ? origin.y + origin.height - height : origin.y,
    width,
    height,
  }
}

export function boxChanged(before: ResizeBox, after: ResizeBox): boolean {
  return (
    Math.round(before.x) !== Math.round(after.x) ||
    Math.round(before.y) !== Math.round(after.y) ||
    Math.round(before.width) !== Math.round(after.width) ||
    Math.round(before.height) !== Math.round(after.height)
  )
}
