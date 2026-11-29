import { ApiError, apiFetch, apiToken } from "@/api/client"
import {
  exportRequest,
  saveServerExport,
  type ChosenTarget,
  type ExportOutcome,
  type ExportRequest,
} from "@/api/export-file"

import { toRequestBody, type PdfDocumentText, type PdfHeaderBody, type PdfOptions } from "./options"

async function preview(
  noteId: string,
  options: PdfOptions,
  text: PdfDocumentText,
  signal?: AbortSignal,
): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/pdf" })
  const token = apiToken()
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}/pdf/preview`, {
    method: "POST",
    headers,
    body: JSON.stringify(toRequestBody(options, text)),
    signal,
  })

  if (!response.ok) {
    // Failures answer as JSON so the error body carries a message.
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null
    throw new ApiError(
      body?.message ?? body?.error ?? response.statusText ?? `Request failed with status ${response.status}`,
      response.status,
      body?.error,
    )
  }

  return response
}

export async function fetchNotePdfPreview(
  noteId: string,
  options: PdfOptions,
  text: PdfDocumentText,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await preview(noteId, options, text, signal)
  return response.arrayBuffer()
}

// Export returns the bytes for a tab with no chooser.
export function saveNotePdf(
  noteId: string,
  options: PdfOptions,
  text: PdfDocumentText,
  save: ExportRequest,
  settled?: ChosenTarget | null,
): Promise<ExportOutcome> {
  const body = toRequestBody(options, text)
  return saveServerExport(
    save,
    (grant) =>
      exportRequest(`/notes/${encodeURIComponent(noteId)}/pdf/${grant === null ? "export" : "save"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(grant === null ? body : { options: body, grant }),
      }),
    settled,
  )
}

export function fetchNotePdfHeader(noteId: string, signal?: AbortSignal): Promise<PdfHeaderBody> {
  return apiFetch<PdfHeaderBody>(`/notes/${encodeURIComponent(noteId)}/pdf/header`, { signal })
}

export function saveNotePdfHeader(noteId: string, header: PdfHeaderBody): Promise<PdfHeaderBody> {
  return apiFetch<PdfHeaderBody>(`/notes/${encodeURIComponent(noteId)}/pdf/header`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(header),
  })
}
