import { useQuery } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { exportRequest, saveServerExport, type ExportOutcome, type ExportRequest } from "@/api/export-file"
import type {
  NoteTransferExportDto,
  NoteTransferImportDto,
  NoteTransferImportResultDto,
  NoteTransferUploadDto,
  TransferFormatDto,
} from "@/api/types"
import { saveOpenNotes } from "@/notes/save/open-note"

const formatsKey = ["notes", "transfer", "formats"] as const

/** Fetched once because the adapters are fixed at startup. */
export function useNoteTransferFormatsQuery(enabled: boolean) {
  return useQuery<TransferFormatDto[], ApiError>({
    queryKey: formatsKey,
    queryFn: () => apiFetch<TransferFormatDto[]>("/notes/transfer/formats"),
    enabled,
    staleTime: Infinity,
  })
}

export function uploadNoteTransferFile(file: File): Promise<NoteTransferUploadDto> {
  const form = new FormData()
  form.append("file", file)
  // Leave out Content-Type so the browser sets the multipart boundary.
  return apiFetch<NoteTransferUploadDto>("/notes/transfer/uploads", { method: "POST", body: form })
}

export function uploadNoteImage(file: File): Promise<{ uploadId: string }> {
  const form = new FormData()
  form.append("file", file)
  return apiFetch<{ uploadId: string }>("/notes/transfer/images", { method: "POST", body: form })
}

/** Failures are ignored because the server also cleans up on a timer. */
export function discardNoteUpload(uploadId: string): Promise<void> {
  return apiSend(`/notes/transfer/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => {})
}

export function runNoteImport(body: NoteTransferImportDto): Promise<NoteTransferImportResultDto> {
  return apiFetch<NoteTransferImportResultDto>("/notes/transfer/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

/** The host exports the notes as stored, so the open ones are saved first. */
export async function runNoteExport(
  body: NoteTransferExportDto,
  save: ExportRequest,
  onUnsaved: () => void,
): Promise<ExportOutcome> {
  if (!(await saveOpenNotes())) onUnsaved()
  return saveServerExport(save, (grant) =>
    exportRequest("/notes/transfer/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, grant }),
    }),
  )
}
