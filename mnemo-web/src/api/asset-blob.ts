import { useEffect, useState } from "react"

import { apiToken } from "./client"

// Asset bytes are fetched with the bearer header because a bare img src cannot send it.

function authHeaders(): Headers {
  const headers = new Headers()
  const token = apiToken()
  if (token) headers.set("Authorization", `Bearer ${token}`)
  return headers
}

export async function fetchAssetBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(path, { headers: authHeaders(), signal })
  if (!response.ok) throw new Error(`Asset ${path} failed (${response.status})`)

  return response.blob()
}

// Only a 404 means missing because an auth fault must not offer a relink.
export async function probeAssetFault(path: string): Promise<"missing" | "unavailable"> {
  try {
    const response = await fetch(path, { headers: authHeaders(), cache: "no-store" })
    void response.body?.cancel()
    return response.status === 404 ? "missing" : "unavailable"
  } catch {
    return "unavailable"
  }
}

export async function fetchAssetBlobUrl(path: string, signal?: AbortSignal): Promise<string> {
  return URL.createObjectURL(await fetchAssetBlob(path, signal))
}

export function useAssetObjectUrl(path: string | null | undefined): string | null {
  return useAssetObject(path).url
}

export interface AssetObject {
  url: string | null
  failed: boolean
}

export function useAssetObject(path: string | null | undefined): AssetObject {
  const [state, setState] = useState<AssetObject & { path: string | null | undefined }>({ path, url: null, failed: false })
  if (state.path !== path) setState({ path, url: null, failed: false })

  useEffect(() => {
    if (!path) return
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
        setState({ path, url: next, failed: false })
      })
      .catch(() => {
        if (!cancelled) setState({ path, url: null, failed: true })
      })

    return () => {
      cancelled = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  return state.path === path ? { url: state.url, failed: state.failed } : { url: null, failed: false }
}
