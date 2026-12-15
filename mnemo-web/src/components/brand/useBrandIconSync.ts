import { useEffect } from "react"

import { apiFetch, apiSend } from "@/api/client"

interface HostIcon {
  key: string | null
}

// Older builds could store a custom app icon. Clearing it brings back the shipped icon.
export function useBrandIconSync(): void {
  useEffect(() => {
    void clearCustomIcon()
  }, [])
}

let cleared: Promise<void> | null = null

function clearCustomIcon(): Promise<void> {
  cleared ??= (async () => {
    try {
      const host = await apiFetch<HostIcon>("/app/brand-icon")
      if (host.key !== null) await apiSend("/app/brand-icon", { method: "DELETE" })
    } catch {
      cleared = null
    }
  })()
  return cleared
}

export function resetBrandIconSync(): void {
  cleared = null
}
