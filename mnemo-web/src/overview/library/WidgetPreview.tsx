import { useMemo } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { cn } from "@/lib/utils"

import { createDefaultSettings, type WidgetManifest } from "../widgets/manifest"
import { TileContent } from "../tile/TileContent"
import { previewExtent } from "./preview-metrics"

interface WidgetPreviewProps {
  manifest: WidgetManifest
  size: WidgetSizeDto
  settings?: Record<string, string>
  boxWidth: number
  boxHeight?: number
  className?: string
  scale?: number
}

export function WidgetPreview({ manifest, size, settings, boxWidth, boxHeight = 168, className, scale: fixedScale }: WidgetPreviewProps) {
  // Memoized so the widget's effects see a stable object.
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
