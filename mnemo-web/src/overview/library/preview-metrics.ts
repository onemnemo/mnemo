import type { WidgetSizeDto } from "@/api/types"

import { FALLBACK_WIDTH, cellWidthFor, MAX_COLUMNS } from "../layout/metrics"
import { sizeInPixels } from "../tile/resize"
import type { WidgetManifest } from "../widgets/manifest"

export const PREVIEW_WELL_WIDTH = 225
export const PREVIEW_WELL_HEIGHT = 150

export const PREVIEW_CELL = cellWidthFor(FALLBACK_WIDTH, MAX_COLUMNS)

export function previewExtent(size: WidgetSizeDto): { width: number; height: number } {
  return sizeInPixels(size, PREVIEW_CELL, MAX_COLUMNS)
}

export function previewSizeOf(manifest: WidgetManifest): WidgetSizeDto {
  const narrow = manifest.supportedSizes.filter((size) => size.columns <= 2)
  if (narrow.length === 0) return manifest.defaultSize
  return narrow.reduce((best, size) => (size.columns * size.rows < best.columns * best.rows ? size : best))
}

export function previewZoom(size: WidgetSizeDto, wellWidth: number, wellHeight: number): number {
  const known = ZOOM[`${size.columns}x${size.rows}`]
  if (known !== undefined) return known
  const { width, height } = previewExtent(size)
  return Math.min(wellWidth / width, wellHeight / height, 1)
}

const ZOOM: Record<string, number> = { "1x1": 0.69, "2x1": 0.416, "1x2": 0.334, "2x2": 0.334, "4x1": 0.27 }
