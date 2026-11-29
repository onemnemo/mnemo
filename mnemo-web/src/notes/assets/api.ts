import { fetchAssetBlob, probeAssetFault } from "@/api/asset-blob"
import { apiFetch, apiSend } from "@/api/client"
import type { NoteAssetDto, NoteAssetSessionDto } from "@/api/types"

const attachmentPrefix = "attachment:"

export function uploadNoteAsset(file: File): Promise<NoteAssetDto> {
  const form = new FormData()
  form.append("file", file)
  // No Content-Type header so the browser sets the multipart boundary.
  return apiFetch<NoteAssetDto>("/notes/assets", { method: "POST", body: form })
}

function isAbsolutePath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/")
}

export function noteAssetRequestPath(path: string): string | null {
  if (path.length === 0) return null

  if (path.toLowerCase().startsWith(attachmentPrefix)) {
    const rest = path.slice(attachmentPrefix.length)
    const end = rest.indexOf(":")
    const guid = end >= 0 ? rest.slice(0, end) : rest
    return guid.length > 0 ? `/api/notes/assets/${encodeURIComponent(guid)}` : null
  }

  // Desktop-era blocks keep the full file path. The host matches it by file name.
  if (isAbsolutePath(path)) {
    return `/api/notes/assets/legacy?path=${encodeURIComponent(path)}`
  }

  if (path.includes("/") || path.includes("\\") || path.includes(":")) return null
  return `/api/notes/assets/${encodeURIComponent(path)}`
}

export function noteAssetFault(path: string): Promise<"missing" | "unavailable"> {
  const requestPath = noteAssetRequestPath(path)
  return requestPath === null ? Promise.resolve("missing") : probeAssetFault(requestPath)
}

export function loadNoteAssetBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const requestPath = noteAssetRequestPath(path)
  if (requestPath === null) return Promise.reject(new Error(`Unresolvable image reference '${path}'`))
  return fetchAssetBlob(requestPath, signal)
}

// While a session is open the host's asset sweep stands down because undo history can reference unsaved uploads.
export function openNoteAssetSession(): Promise<string> {
  return apiFetch<NoteAssetSessionDto>("/notes/asset-sessions", { method: "POST" }).then((dto) => dto.sessionId)
}

export function closeNoteAssetSession(sessionId: string): Promise<void> {
  return apiSend(`/notes/asset-sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" })
}
