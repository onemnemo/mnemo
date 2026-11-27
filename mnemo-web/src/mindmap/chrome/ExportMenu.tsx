import { useMemo, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { rasterSize } from "../export/raster"
import type { MapExportFormat } from "../export/save"
import { returnFocusToMap } from "../page/route-guards"
import { barButton } from "@/components/shell/pagebar/bar-button"
import { keepCanvasFocus } from "./keep-canvas-focus"
import { ExportSegmentRow } from "./ExportSegmentRow"

export type ExportScale = 1 | 2 | 3

export interface ExportMenuProps {
  onExport: (format: MapExportFormat, transparent: boolean, scale: ExportScale) => void
  onCopyImage: (transparent: boolean, scale: ExportScale) => void
  onMoreFormats: () => void
  /** The picture's size before scaling. Read when the menu opens, so it costs nothing while closed. */
  pictureSize?: () => { width: number; height: number } | null
  /** False for a map with nothing on it, which there is no picture of to take. */
  canExport: boolean
}

const SCALES: readonly ExportScale[] = [1, 2, 3]

/**
 * Taking the map out of the app.
 *
 * The settings sit on top because they apply to the formats under them. The paper is a property of
 * the export rather than of the map, so it is asked here and kept only while the map page is open.
 * A map dropped into a document usually wants no background and the same map saved to look at
 * usually does, and neither is a thing to have decided in advance.
 */
export function ExportMenu({ onExport, onCopyImage, onMoreFormats, pictureSize, canExport }: ExportMenuProps) {
  const t = useT()
  const locale = useI18nStore((state) => state.language)
  const [transparent, setTransparent] = useState(false)
  const [scale, setScale] = useState<ExportScale>(2)
  const [open, setOpen] = useState(false)

  const picture = useMemo(() => (open ? (pictureSize?.() ?? null) : null), [open, pictureSize])
  const pixels = picture ? rasterSize(picture, scale) : null

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger asChild>
        <button
          type="button"
          {...keepCanvasFocus}
          disabled={!canExport}
          title={t("Mindmap", "ExportMap")}
          aria-label={t("Mindmap", "ExportMap")}
          className={barButton()}
        >
          <AppIcon name="common/download" size={15} className="text-ink-icon" />
          {t("Mindmap", "Export")}
        </button>
      </MenuTrigger>

      <MenuContent align="end" className="w-[280px]" onCloseAutoFocus={returnFocusToMap}>
        <ExportSegmentRow
          label={t("Mindmap", "ExportBackground")}
          value={transparent ? "none" : "paper"}
          onPick={(next) => setTransparent(next === "none")}
          segments={[
            { value: "paper", label: t("Mindmap", "ExportBackgroundPaper"), face: t("Mindmap", "ExportBackgroundPaper") },
            { value: "none", label: t("Mindmap", "ExportBackgroundNone"), face: t("Mindmap", "ExportBackgroundNone") },
          ]}
        />
        <ExportSegmentRow
          label={t("Mindmap", "ExportSize")}
          value={scale}
          onPick={setScale}
          segments={SCALES.map((value) => {
            const text = t("Mindmap", "ExportScaleFormat", { 0: value })
            return { value, label: text, face: text }
          })}
        />

        <MenuSeparator />

        <MenuItem
          icon="common/image"
          onSelect={() => onExport("png", transparent, scale)}
          description={
            pixels
              ? t("Mindmap", "ExportPngSize", {
                  0: pixels.width.toLocaleString(locale),
                  1: pixels.height.toLocaleString(locale),
                })
              : undefined
          }
        >
          {t("Mindmap", "ExportPngImage")}
        </MenuItem>
        <MenuItem
          icon="notes/code"
          onSelect={() => onExport("svg", transparent, scale)}
          description={t("Mindmap", "ExportSvgHint")}
        >
          {t("Mindmap", "ExportSvgImage")}
        </MenuItem>
        <MenuItem
          icon="notes/bullet-list"
          onSelect={() => onExport("markdown", transparent, scale)}
          description={t("Mindmap", "ExportMarkdownHint")}
        >
          {t("Mindmap", "ExportMarkdown")}
        </MenuItem>

        <MenuSeparator />

        <MenuItem icon="common/copy" onSelect={() => onCopyImage(transparent, scale)}>
          {t("Mindmap", "ExportCopyImage")}
        </MenuItem>
        <MenuItem icon="common/file-text" onSelect={onMoreFormats} description={t("Mindmap", "ExportMoreFormatsHint")}>
          {t("Mindmap", "ExportMoreFormats")}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
