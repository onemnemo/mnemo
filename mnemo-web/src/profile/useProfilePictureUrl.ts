import { useAssetObjectUrl } from "@/api/asset-blob"

import { customProfilePictureRequestPath } from "./assets"

export function useProfilePictureUrl(stored: string): string | null {
  return useAssetObjectUrl(customProfilePictureRequestPath(stored))
}
