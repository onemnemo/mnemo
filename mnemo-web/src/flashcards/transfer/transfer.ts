import type { TransferFormatDto, TransferUploadDto } from "@/api/types"
import type { QueuedImport } from "@/components/transfer/import-queue"

/** The only format that holds more than one deck's structure. */
const PACKAGE_FORMAT = "flashcards.mnemo"

export interface QueuedFile extends QueuedImport {
  formatName?: string
  /** Null for a format that only knows its count after import. */
  cardCount?: number | null
}

export function queuedFromUpload(key: string, upload: TransferUploadDto): QueuedFile {
  return {
    key,
    name: upload.fileName,
    sizeBytes: upload.sizeBytes,
    status: upload.canImport ? "ready" : "rejected",
    uploadId: upload.uploadId,
    formatId: upload.formatId,
    formatName: upload.formatName,
    cardCount: upload.cardCount,
    notes: upload.warnings.length > 0 ? upload.warnings : undefined,
    evidence: upload.evidence ?? undefined,
  }
}

export function exportKind(wholeCollection: boolean | undefined): string {
  return wholeCollection === true ? "backup" : "export"
}

/** Wider selections and folders get only the package format. That format keeps subfolders. */
export function exportFormats(
  formats: readonly TransferFormatDto[],
  deckCount: number,
  hasFolders = false,
): TransferFormatDto[] {
  const exportable = formats.filter((format) => format.supportsExport)
  return deckCount === 1 && !hasFolders
    ? exportable
    : exportable.filter((format) => format.formatId === PACKAGE_FORMAT)
}

/** A partial sum would understate the import. One unknown count means no total. */
export function readyCardCount(queue: readonly QueuedFile[]): number | null {
  const ready = queue.filter((file) => file.status === "ready")
  if (ready.length === 0 || ready.some((file) => typeof file.cardCount !== "number")) return null
  return ready.reduce((sum, file) => sum + (file.cardCount ?? 0), 0)
}
