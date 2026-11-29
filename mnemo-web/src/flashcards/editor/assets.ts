import { useState } from "react"

import { apiFetch } from "@/api/client"
import type { CardAssetDto } from "@/api/types"

export function uploadCardAsset(file: File): Promise<CardAssetDto> {
  const form = new FormData()
  form.append("file", file)
  // No Content-Type header because the browser sets the multipart boundary.
  return apiFetch<CardAssetDto>("/flashcards/assets", { method: "POST", body: form })
}

export function cardAssetUrl(assetId: string | null | undefined): string | null {
  return assetId ? `/api/flashcards/assets/${encodeURIComponent(assetId)}` : null
}

export function useImageFailure(url: string | null): { failed: boolean; onError: () => void } {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  return { failed: url !== null && failedUrl === url, onError: () => setFailedUrl(url) }
}

