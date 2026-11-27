import { useCallback } from "react"

import { describeError } from "@/api/error-copy"
import { announceExport, exportSaveOptions } from "@/api/export-file"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import type { ExportMenuProps, ExportScale } from "../chrome/ExportMenu"
import { copyMapImage, exportMap, type MapExportFormat } from "../export/save"
import { pictureSize } from "../export/svg"
import type { Scene } from "../model/scene"
import { useMindmapTransfer } from "../transfer/store"

/**
 * Taking the map out as a file or a picture.
 *
 * The scene rather than the document, because a picture of a map is a picture of what is on the
 * screen: a collapsed branch is not in it, and a box is the size its label came out at here. The
 * outline ignores all of that and is fetched from the server instead.
 */
export function useMapExport(
  mapId: string | undefined,
  title: string | undefined,
  scene: Scene | null,
): Omit<ExportMenuProps, "canExport"> {
  const t = useT()

  const requestFor = useCallback(
    (transparent: boolean) =>
      scene && mapId
        ? { id: mapId, title: title ?? "", scene, transparent, save: exportSaveOptions((key) => t("Common", key)) }
        : null,
    [mapId, scene, t, title],
  )

  const onExport = useCallback(
    async (format: MapExportFormat, transparent: boolean, scale: ExportScale) => {
      const request = requestFor(transparent)
      if (!request) return
      try {
        const outcome = await exportMap(format, request, scale)
        // Dismissing the chooser is a decision, not a result, so nothing is said about it.
        announceExport(outcome, {
          title: t("Common", "ExportCompleteTitle"),
          downloaded: t("Common", "TransferExportFinished"),
        })
      } catch (error) {
        toast.warning(t("Mindmap", "ExportFailedTitle"), { description: describeError(t, error) })
      }
    },
    [requestFor, t],
  )

  const onCopyImage = useCallback(
    async (transparent: boolean, scale: ExportScale) => {
      const request = requestFor(transparent)
      if (!request) return
      try {
        await copyMapImage(request, scale)
        toast.success(t("Mindmap", "ExportCopied"))
      } catch (error) {
        toast.warning(t("Mindmap", "ExportFailedTitle"), { description: describeError(t, error) })
      }
    },
    [requestFor, t],
  )

  const onMoreFormats = useCallback(() => {
    if (!mapId) return
    const label = title || t("Mindmap", "UntitledMap")
    useMindmapTransfer.getState().open({ direction: "export", scope: { label, mapIds: [mapId] } })
  }, [mapId, t, title])

  const scenePictureSize = useCallback(() => (scene ? pictureSize(scene) : null), [scene])

  return {
    onExport: (format, transparent, scale) => void onExport(format, transparent, scale),
    onCopyImage: (transparent, scale) => void onCopyImage(transparent, scale),
    onMoreFormats,
    pictureSize: scenePictureSize,
  }
}
