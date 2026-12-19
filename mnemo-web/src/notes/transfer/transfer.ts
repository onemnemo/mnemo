import type { NoteFolderDto, NoteSummaryDto, TransferFormatDto } from "@/api/types"
import type { QueuedImport } from "@/components/transfer/import-queue"

export const PACKAGE_FORMAT = "notes.mnemo"

export const MARKDOWN_FORMAT = "notes.markdown"

export interface QueuedFile extends QueuedImport {
  formatName?: string
  noteCount?: number | null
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
