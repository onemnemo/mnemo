import type { NoteFolderDto, NoteSummaryDto, NoteTransferUploadDto, TransferFormatDto } from "@/api/types"
import type { QueuedImport } from "@/components/transfer/import-queue"

export const PACKAGE_FORMAT = "notes.mnemo"

export const MARKDOWN_FORMAT = "notes.markdown"

export interface QueuedFile extends QueuedImport {
  formatName?: string
  noteCount?: number | null
}

export function queuedFromUpload(key: string, upload: NoteTransferUploadDto): QueuedFile {
  return {
    key,
    name: upload.fileName,
    sizeBytes: upload.sizeBytes,
    status: upload.canImport ? "ready" : "rejected",
    uploadId: upload.uploadId,
    formatId: upload.formatId,
    formatName: upload.formatName,
    noteCount: upload.noteCount,
    notes: upload.warnings.length > 0 ? upload.warnings : undefined,
    evidence: upload.evidence ?? undefined,
  }
}

/** Only the package format holds several notes or a folder because markdown cannot hold a folder. */
export function exportFormats(
  formats: readonly TransferFormatDto[],
  noteCount: number,
  hasFolders = false,
): TransferFormatDto[] {
  const exportable = formats.filter((format) => format.supportsExport)
  return noteCount === 1 && !hasFolders
    ? exportable
    : exportable.filter((format) => format.formatId === PACKAGE_FORMAT)
}

/** Null unless every file reports a count since a partial sum is misleading. */
export function readyNoteCount(queue: readonly QueuedFile[]): number | null {
  const ready = queue.filter((file) => file.status === "ready")
  if (ready.length === 0 || ready.some((file) => typeof file.noteCount !== "number")) return null
  return ready.reduce((sum, file) => sum + (file.noteCount ?? 0), 0)
}

function markdownTitle(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  const stem = dot >= 0 ? fileName.slice(0, dot) : fileName
  return stem.trim() ? stem : "Imported Note"
}

/** The host compares titles ignoring case so both sides are upper-cased. */
export function markdownCollisions(
  queue: readonly QueuedFile[],
  notes: readonly NoteSummaryDto[],
  folders: readonly NoteFolderDto[],
  targetFolderId: string | null,
): Set<string> {
  const titlesByFolder = new Map<string, Set<string>>()
  const colliding = new Set<string>()
  for (const file of queue) {
    if (file.status !== "ready" || file.formatId !== MARKDOWN_FORMAT) continue
    const names = (file.path ?? "").split("/").map((name) => name.trim().toUpperCase()).filter(Boolean)
    let folderId: string | null | undefined = targetFolderId
    for (const name of names) {
      folderId = folders.find((folder) => folder.parentId === folderId && folder.name.toUpperCase() === name)?.id
      if (folderId === undefined) break
    }
    const key = folderId === undefined ? `new:${names.join("/")}` : `id:${folderId ?? ""}`
    let taken = titlesByFolder.get(key)
    if (!taken) {
      const here = folderId === undefined ? [] : notes.filter((note) => !note.parentNoteId && note.folderId === folderId)
      taken = new Set(here.map((note) => note.title.toUpperCase()))
      titlesByFolder.set(key, taken)
    }
    const title = markdownTitle(file.name).toUpperCase()
    if (taken.has(title)) colliding.add(file.key)
    else taken.add(title)
  }
  return colliding
}
