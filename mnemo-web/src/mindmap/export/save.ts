import { exportRequest, saveExport, saveServerExport, type ExportOutcome, type ExportSaveOptions } from "@/api/export-file"
import { KeyedError } from "@/i18n/keyed-error"
import { copyBakedImage } from "@/notes/editor/blocks/image-bake"

import { fetchImageDataUri } from "../assets"
import { imageRefOf } from "../scene/content"
import { canvasMeasurer, FONT_FAMILY, MONO_FAMILY } from "../scene/measure"
import { createColorFlattener } from "./colors"
import { inlineFonts } from "./fonts"
import { rasterize } from "./raster"
import { emitSvg, type SvgPicture } from "./svg"
import type { Scene } from "../model/scene"

export type MapExportFormat = "png" | "svg" | "markdown"

export interface MapExportRequest {
  readonly id: string
  readonly title: string
  readonly scene: Scene
  readonly transparent?: boolean
  readonly save: ExportSaveOptions
}

const FACES = ["Inter", "Geist Mono"]

export async function exportMap(
  format: MapExportFormat,
  request: MapExportRequest,
  scale = 2,
): Promise<ExportOutcome> {
  if (format === "markdown") {
    // The grant rides in the query because the outline request is a GET.
    return saveServerExport({ ...request.save, fileName: fileName(request.title, "md") }, (grant) =>
      exportRequest(
        `/mindmaps/${encodeURIComponent(request.id)}/outline${grant === null ? "" : `?grant=${encodeURIComponent(grant)}`}`,
      ),
    )
  }

  if (format === "svg") {
    const picture = draw(request, await collectImages(request.scene))
    return saveExport(new Blob([picture.markup], { type: "image/svg+xml;charset=utf-8" }), {
      ...request.save,
      fileName: fileName(request.title, "svg"),
    })
  }

  return saveExport(await renderMapPng(request, scale), {
    ...request.save,
    fileName: fileName(request.title, "png"),
  })
}

export async function renderMapPng(request: MapExportRequest, scale = 2): Promise<Blob> {
  const [style, images] = await Promise.all([
    inlineFonts(FACES).catch(() => ""),
    collectImages(request.scene),
  ])
  return rasterize(draw(request, images, style), scale)
}

export async function copyMapImage(request: MapExportRequest, scale = 2): Promise<void> {
  try {
    await copyBakedImage(renderMapPng(request, scale))
  } catch {
    throw new KeyedError("Mindmap", "ExportCopyFailed")
  }
}

async function collectImages(scene: Scene): Promise<ReadonlyMap<string, string>> {
  const wanted = new Set<string>()
  for (const element of scene.elements) {
    const image = imageRefOf(element.content)
    if (image && image.assetId) {
      wanted.add(image.assetId)
    }
  }

  const resolved = new Map<string, string>()
  await Promise.all(
    Array.from(wanted, async (assetId) => {
      const uri = await fetchImageDataUri(assetId)
      if (uri) {
        resolved.set(assetId, uri)
      }
    }),
  )
  return resolved
}

function draw(
  request: MapExportRequest,
  images: ReadonlyMap<string, string>,
  style?: string,
): SvgPicture {
  const colors = createColorFlattener()
  try {
    const picture = emitSvg(request.scene, {
      color: colors.flatten,
      measure: canvasMeasurer(FONT_FAMILY),
      measureMono: canvasMeasurer(MONO_FAMILY),
      background: request.transparent ? null : "var(--canvas)",
      style,
      image: (assetId) => images.get(assetId) ?? null,
    })
    if (!picture) {
      throw new KeyedError("Mindmap", "ExportNothingToDraw")
    }
    return picture
  } finally {
    colors.dispose()
  }
}

function fileName(title: string, extension: string): string {
  const name = title.replace(/[\\/:*?"<>|]/g, "_").trim() || "mindmap"
  return `${name}.${extension}`
}
