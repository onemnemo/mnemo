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
  const ordered = [...sizes].sort((a, b) => a.columns * a.rows - b.columns * b.rows || a.columns - b.columns)
  const index = ordered.findIndex((size) => sameSize(size, current))
  if (index < 0) return current
  return ordered[Math.min(ordered.length - 1, Math.max(0, index + direction))]
}
