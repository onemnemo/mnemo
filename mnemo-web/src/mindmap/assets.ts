import { useEffect, useState } from "react"

import { apiFetch } from "@/api/client"
import { fetchAssetBlob, fetchAssetBlobUrl } from "@/api/asset-blob"

export interface MindmapAsset {
  assetId: string
  sizeBytes: number
}

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"])

// Not image/* because that would offer SVG and TIFF. The store refuses both.
export const IMAGE_ACCEPT = ".png,.jpg,.jpeg,.gif,.webp,.bmp"

export function isStorableImage(type: string): boolean {
  return IMAGE_TYPES.has(type)
}

export function imageFilesOf(data: DataTransfer | null): File[] {
  if (!data) {
    return []
  }
  return Array.from(data.files).filter((file) => IMAGE_TYPES.has(file.type))
}

export function uploadMindmapImage(file: File): Promise<MindmapAsset> {
  const form = new FormData()
  form.append("file", file)
  // The browser sets the multipart boundary. Content-Type must stay unset.
  return apiFetch<MindmapAsset>("/mindmaps/assets", { method: "POST", body: form })
}

/** A hand-written document can hold a full path. Only the file name is used. */
export function mindmapImagePath(assetId: string | null | undefined): string | null {
  const name = assetId?.split(/[\\/]/).pop()?.trim()
  return name ? `/api/mindmaps/assets/${encodeURIComponent(name)}` : null
}

export interface MindmapImage {
  readonly url: string | null
  readonly missing: boolean
}

/** A plain `src` cannot send the API bearer token. */
export function useMindmapImage(assetId: string | null | undefined): MindmapImage {
  const path = mindmapImagePath(assetId)
  const [state, setState] = useState<MindmapImage>({ url: null, missing: false })

  useEffect(() => {
    setState({ url: null, missing: false })
    if (!path) {
      setState({ url: null, missing: true })
      return
    }

    let objectUrl: string | null = null
    let cancelled = false
    const controller = new AbortController()

    fetchAssetBlobUrl(path, controller.signal)
      .then((next) => {
        if (cancelled) {
          URL.revokeObjectURL(next)
          return
        }
        objectUrl = next
        setState({ url: next, missing: false })
      })
      .catch(() => {
        // An abort means the effect was torn down. The file is not missing.
        if (!cancelled) {
          setState({ url: null, missing: true })
        }
      })

    return () => {
      cancelled = true
      controller.abort()
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [path])

  return state
}

// Same numbers as the desktop app. A photo arrives the same size in either.
export const IMAGE_FIT = { maxWidth: 360, maxHeight: 280, minSize: 40 } as const

export function fitImageBox(naturalWidth: number, naturalHeight: number): [number, number] {
  const { maxWidth, maxHeight, minSize } = IMAGE_FIT
  if (!(naturalWidth >= 1) || !(naturalHeight >= 1)) {
    return [maxWidth / 2, maxHeight / 2]
  }

  const scale = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight)
  return [
    Math.round(Math.max(minSize, naturalWidth * scale)),
    Math.round(Math.max(minSize, naturalHeight * scale)),
  ]
}

/** A file that will not decode still gets a box so the element never has no size. */
export async function measureImageFile(file: File): Promise<[number, number]> {
  const url = URL.createObjectURL(file)
  try {
    const size = await new Promise<[number, number]>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve([image.naturalWidth, image.naturalHeight])
      image.onerror = () => reject(new Error("The image could not be read."))
      image.src = url
    })
    return fitImageBox(size[0], size[1])
  } catch {
    return fitImageBox(0, 0)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Blob URLs are refused inside an SVG loaded as an image. The bytes go in the file. */
export async function fetchImageDataUri(assetId: string): Promise<string | null> {
  const path = mindmapImagePath(assetId)
  if (!path) {
    return null
  }

  try {
    const blob = await fetchAssetBlob(path)
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error("The image could not be read."))
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}
