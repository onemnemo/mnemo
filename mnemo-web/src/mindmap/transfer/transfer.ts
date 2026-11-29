import type { MindmapTransferUploadDto, TransferFormatDto } from "@/api/types"
import type { QueuedImport } from "@/components/transfer/import-queue"


export interface QueuedFile extends QueuedImport {
  formatName?: string
  mapCount?: number | null
}

export function queuedFromUpload(key: string, upload: MindmapTransferUploadDto): QueuedFile {
  return {
    key,
    name: upload.fileName,
    sizeBytes: upload.sizeBytes,
    status: upload.canImport ? "ready" : "rejected",
    uploadId: upload.uploadId,
    formatId: upload.formatId,
    formatName: upload.formatName,
    mapCount: upload.mapCount,
    notes: upload.warnings.length > 0 ? upload.warnings : undefined,
    evidence: upload.evidence ?? undefined,
  }
}

// Not filtered by selection size because the .mnemo package holds any number of maps.
export function exportFormats(formats: readonly TransferFormatDto[]): TransferFormatDto[] {
  return formats.filter((format) => format.supportsExport)
}

// One unknown file makes the total null because a partial sum would mislead.
export function readyMapCount(queue: readonly QueuedFile[]): number | null {
  const ready = queue.filter((file) => file.status === "ready")
  if (ready.length === 0 || ready.some((file) => typeof file.mapCount !== "number")) {
    return null
  }
  return ready.reduce((sum, file) => sum + (file.mapCount ?? 0), 0)
}
