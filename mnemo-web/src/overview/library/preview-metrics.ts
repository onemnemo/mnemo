import type { WidgetSizeDto } from "@/api/types"

import { FALLBACK_WIDTH, GAP, ROW_HEIGHT, cellWidthFor, MAX_COLUMNS } from "../layout/metrics"
import type { WidgetManifest } from "../widgets/manifest"

/** The well a card previews in, inside the 1020px dialog's three-up grid. */
export const PREVIEW_WELL_WIDTH = 225
export const PREVIEW_WELL_HEIGHT = 150

/** One column of the default board, so a preview has the proportions of a tile on it. */
export const PREVIEW_CELL = cellWidthFor(FALLBACK_WIDTH, MAX_COLUMNS)

/** The pixel box a tile of this size has on the default board. */
export function previewExtent(size: WidgetSizeDto): { width: number; height: number } {
  return {
    width: size.columns * PREVIEW_CELL + (size.columns - 1) * GAP,
    height: size.rows * ROW_HEIGHT + (size.rows - 1) * GAP,
  }
}

/** The smallest size of at most two columns, or the default when the widget has none. */
export function previewSizeOf(manifest: WidgetManifest): WidgetSizeDto {
  const narrow = manifest.supportedSizes.filter((size) => size.columns <= 2)
  if (narrow.length === 0) return manifest.defaultSize
  return narrow.reduce((best, size) => (size.columns * size.rows < best.columns * best.rows ? size : best))
}

/**
 * How far each size is zoomed in a card, so a small tile reads and a big one still fits the well.
 * A size outside the table is fitted to the well.
 */
export function previewZoom(size: WidgetSizeDto, wellWidth: number, wellHeight: number): number {
  const known = ZOOM[`${size.columns}x${size.rows}`]
  if (known !== undefined) return known
  const { width, height } = previewExtent(size)
  return Math.min(wellWidth / width, wellHeight / height, 1)
}

const ZOOM: Record<string, number> = { "1x1": 0.69, "2x1": 0.416, "1x2": 0.334, "2x2": 0.334, "4x1": 0.27 }
