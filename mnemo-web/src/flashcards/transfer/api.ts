import { useQuery } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { exportRequest, saveServerExport, type ExportOutcome, type ExportRequest } from "@/api/export-file"
import type {
  TransferExportDto,
  TransferFormatDto,
  TransferImportDto,
  TransferImportResultDto,
  TransferUploadDto,
} from "@/api/types"

const formatsKey = ["flashcards", "transfer", "formats"] as const

/** Formats change only with the build. The list is never refetched. */
export function useTransferFormatsQuery(enabled: boolean) {
  return useQuery<TransferFormatDto[], ApiError>({
    queryKey: formatsKey,
    queryFn: () => apiFetch<TransferFormatDto[]>("/flashcards/transfer/formats"),
    enabled,
    staleTime: Infinity,
  })
}

export function uploadTransferFile(file: File): Promise<TransferUploadDto> {
  const form = new FormData()
  form.append("file", file)
  // Leave Content-Type unset so the browser sets the multipart boundary.
  return apiFetch<TransferUploadDto>("/flashcards/transfer/uploads", { method: "POST", body: form })
}

/** Failures are ignored since the server also clears staged files on a timer. */
export function discardUpload(uploadId: string): Promise<void> {
  return apiSend(`/flashcards/transfer/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(
    () => {},
  )
}

export function runImport(body: TransferImportDto): Promise<TransferImportResultDto> {
  return apiFetch<TransferImportResultDto>("/flashcards/transfer/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export function runExport(body: TransferExportDto, save: ExportRequest): Promise<ExportOutcome> {
  return saveServerExport(save, (grant) =>
    exportRequest("/flashcards/transfer/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, grant }),
    }),
  )
}
