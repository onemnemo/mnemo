import { useQuery } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { exportRequest, saveServerExport, type ExportOutcome, type ExportRequest } from "@/api/export-file"
import type {
  MindmapTransferExportDto,
  MindmapTransferImportDto,
  MindmapTransferImportResultDto,
  MindmapTransferUploadDto,
  TransferFormatDto,
} from "@/api/types"

const formatsKey = ["mindmap", "transfer", "formats"] as const

// Fetched once because the adapters are fixed at startup.
export function useMindmapTransferFormatsQuery(enabled: boolean) {
  return useQuery<TransferFormatDto[], ApiError>({
    queryKey: formatsKey,
    queryFn: () => apiFetch<TransferFormatDto[]>("/mindmaps/transfer/formats"),
    enabled,
    staleTime: Infinity,
  })
}

export function uploadMindmapTransferFile(file: File): Promise<MindmapTransferUploadDto> {
  const form = new FormData()
  form.append("file", file)
  // Sends no Content-Type header because the browser must set the multipart boundary itself.
  return apiFetch<MindmapTransferUploadDto>("/mindmaps/transfer/uploads", { method: "POST", body: form })
}

// Failures are ignored because the server also clears staged files on a timer.
export function discardMindmapUpload(uploadId: string): Promise<void> {
  return apiSend(`/mindmaps/transfer/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => {})
}

export function runMindmapImport(body: MindmapTransferImportDto): Promise<MindmapTransferImportResultDto> {
  return apiFetch<MindmapTransferImportResultDto>("/mindmaps/transfer/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export function runMindmapExport(body: MindmapTransferExportDto, save: ExportRequest): Promise<ExportOutcome> {
  return saveServerExport(save, (grant) =>
    exportRequest("/mindmaps/transfer/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, grant }),
    }),
  )
}
