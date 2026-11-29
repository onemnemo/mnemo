import type { WidgetSizeDto } from "@/api/types"

import { spanHeight, spanWidth } from "../layout/metrics"
import { sameSize } from "../widgets/manifest"

export function sizeInPixels(size: WidgetSizeDto, cellWidth: number, columnCount: number): { width: number; height: number } {
  // A narrow board clamps every span to its own width.
  const columns = Math.min(size.columns, columnCount)
  return { width: spanWidth(columns, cellWidth), height: spanHeight(size.rows) }
}

// Sizes that draw the same box take the fewest columns.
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

export function stepSize(sizes: readonly WidgetSizeDto[], current: WidgetSizeDto, direction: 1 | -1): WidgetSizeDto {
  const ordered = sizesInOrder(sizes)
  const index = ordered.findIndex((size) => sameSize(size, current))
  if (index < 0) return current
  return ordered[Math.min(ordered.length - 1, Math.max(0, index + direction))]
}

export interface Footprint {
  size: WidgetSizeDto
  width: number
  height: number
}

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

export function sizesInOrder(sizes: readonly WidgetSizeDto[]): WidgetSizeDto[] {
  return [...sizes].sort((a, b) => a.columns * a.rows - b.columns * b.rows || a.columns - b.columns)
}
