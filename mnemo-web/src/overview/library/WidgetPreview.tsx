import { useMemo } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { cn } from "@/lib/utils"

import { createDefaultSettings, type WidgetManifest } from "../widgets/manifest"
import { TileContent } from "../tile/TileContent"
import { previewExtent } from "./preview-metrics"

interface WidgetPreviewProps {
  manifest: WidgetManifest
  size: WidgetSizeDto
  /** Overrides the manifest defaults, so a settings dialog can preview what it is editing. */
  settings?: Record<string, string>
  boxWidth: number
  boxHeight?: number
  /** The stage the tile sits on: its tone, radius and edges. */
  className?: string
  /** A fixed scale, so previews of different widgets share one text size. Defaults to fitting the box. */
  scale?: number
}

/**
 * A widget rendered at true proportions and scaled to fit its box.
 *
 * Scaled rather than reflowed, on purpose: a preview that lays itself out for the preview box is
 * not a preview, it is a second design that happens to share a name. Shrinking the real thing is
 * the only version that cannot lie about what you are going to get.
 *
 * It renders the real component, so the caller supplies the data: the gallery wraps previews in a
 * client seeded with sample data.
 */
export function WidgetPreview({ manifest, size, settings, boxWidth, boxHeight = 168, className, scale: fixedScale }: WidgetPreviewProps) {
  // A throwaway instance, memoised only so the widget's own effects do not see a new object every
  // render. It never reaches the board or the wire.
  const instance = useMemo<WidgetInstanceDto>(
    () => ({
      instanceId: `preview:${manifest.widgetId}`,
      widgetId: manifest.widgetId,
      size,
      column: -1,
      row: -1,
      order: 0,
      settings: settings ?? createDefaultSettings(manifest),
    }),
    [manifest, size, settings],
  )

  const { width: realWidth, height: realHeight } = previewExtent(size)
  // Never scaled up: a 1x1 blown up to fill a 300px box is a different design from the one that
  // will actually land on the board.
  const scale = fixedScale ?? Math.min(boxWidth / realWidth, boxHeight / realHeight, 1)

  return (
    <div
      className={cn("flex items-center justify-center overflow-hidden", className)}
      style={{ height: boxHeight }}
    >
      <div
        style={{ width: realWidth, height: realHeight, transform: `scale(${scale})`, ["--frame" as string]: "var(--surface-float)" }}
        aria-hidden
        inert
        className="pointer-events-none shrink-0 overflow-hidden rounded-xl bg-frame shadow-raised"
      >
        <TileContent instance={instance} renderColumns={size.columns} />
      </div>
    </div>
  )
}
