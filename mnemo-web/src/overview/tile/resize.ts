import type { WidgetSizeDto } from "@/api/types"

import { GAP, ROW_HEIGHT } from "../layout/metrics"
import { sameSize } from "../widgets/manifest"

/** The pixel size a span draws at on a board of this column count and cell width. */
export function sizeInPixels(size: WidgetSizeDto, cellWidth: number, columnCount: number): { width: number; height: number } {
  // A narrow board clamps every span to its own width, so a wide size is no wider than a narrow one.
  const columns = Math.min(size.columns, columnCount)
  return {
    width: columns * cellWidth + (columns - 1) * GAP,
    height: size.rows * ROW_HEIGHT + (size.rows - 1) * GAP,
  }
}

/**
 * The supported size closest to where the corner is being dragged, by distance across both axes.
 *
 * Ties keep the current size, so a pointer that sits between two equally good answers does not make
 * the tile flicker between them. Sizes that draw the same box, as on a narrow board, fall to the
 * one with the fewest columns, and any other tie to declaration order.
 */
export function snapSize(
  sizes: readonly WidgetSizeDto[],
  current: WidgetSizeDto,
  want: { width: number; height: number },
  cellWidth: number,
  columnCount: number,
): WidgetSizeDto {
  let best = current
  let bestDistance = Number.POSITIVE_INFINITY
  let bestPixels = { width: -1, height: -1 }

  for (const size of sizes) {
    const pixels = sizeInPixels(size, cellWidth, columnCount)
    const distance = Math.abs(pixels.width - want.width) + Math.abs(pixels.height - want.height)
    const isCloser = distance < bestDistance
    const isTieForCurrent = distance === bestDistance && sameSize(size, current)
    const isNarrowerTwin =
      distance === bestDistance &&
      pixels.width === bestPixels.width &&
      pixels.height === bestPixels.height &&
      !sameSize(best, current) &&
      size.columns < best.columns
    if (isCloser || isTieForCurrent || isNarrowerTwin) {
      best = size
      bestDistance = distance
      bestPixels = pixels
    }
  }

  return best
}

/** One step through the sizes ordered smallest to largest, for the keyboard. Stops at the ends. */
export function stepSize(sizes: readonly WidgetSizeDto[], current: WidgetSizeDto, direction: 1 | -1): WidgetSizeDto {
  const ordered = sizesInOrder(sizes)
  const index = ordered.findIndex((size) => sameSize(size, current))
  if (index < 0) return current
  return ordered[Math.min(ordered.length - 1, Math.max(0, index + direction))]
}

/** A size the widget allows, as the box it would draw, for the guides shown while resizing. */
export interface Footprint {
  size: WidgetSizeDto
  width: number
  height: number
}

/**
 * One footprint per distinct box. On a narrow board several spans clamp to the same width, and two
 * outlines on top of each other would read as one that cannot be told apart from the other.
 */
export function footprintsOf(sizes: readonly WidgetSizeDto[], cellWidth: number, columnCount: number): Footprint[] {
  const seen = new Set<string>()
  const result: Footprint[] = []
  for (const size of sizes) {
    const { width, height } = sizeInPixels(size, cellWidth, columnCount)
    const key = `${width}x${height}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ size, width, height })
  }
  return result
}

/**
 * The box the tile may be drawn at while the corner is held: free between half the smallest allowed
 * box and the largest one, so it follows the pointer without ever outgrowing what it could become.
 */
export function clampToFootprints(
  want: { width: number; height: number },
  footprints: readonly Footprint[],
): { width: number; height: number } {
  if (footprints.length === 0) return want
  const widths = footprints.map((f) => f.width)
  const heights = footprints.map((f) => f.height)
  return {
    width: Math.min(Math.max(...widths), Math.max(want.width, Math.min(...widths) / 2)),
    height: Math.min(Math.max(...heights), Math.max(want.height, Math.min(...heights) / 2)),
  }
}

/** The sizes smallest to largest, for the tooltip. */
export function sizesInOrder(sizes: readonly WidgetSizeDto[]): WidgetSizeDto[] {
  return [...sizes].sort((a, b) => a.columns * a.rows - b.columns * b.rows || a.columns - b.columns)
}
