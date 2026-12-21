import type { NoteFolderDto, NoteSummaryDto } from "@/api/types"
import type { DatabasePlaces } from "@/databases/places"
import { folderChain } from "@/library/tree-model"

export interface RecentNoteRow {
  noteId: string
  title: string
  /** The database a row is in, shown in place of a folder. */
  context?: string
  meta: string
  date: string
  emoji: string | null
  isDatabase?: boolean
}

export interface RecentNoteOptions {
  days: number
  limit: number
  places: DatabasePlaces
  // Only the literal date means created. Anything else means modified.
  sortBy: string
  now: number
  formatDate: (timestamp: string, now: number) => string
  untitled: string
}

// Composed live from the folder list so a renamed folder is never stale.
export function folderPath(folders: readonly NoteFolderDto[], folderId: string | null): string {
  return folderChain(folderId, folders)
    .map((folder) => folder.name.trim())
    .filter((name) => name !== "")
    .join(" / ")
}

export function buildRecentNoteRows(
  notes: readonly NoteSummaryDto[],
  folders: readonly NoteFolderDto[],
  options: RecentNoteOptions,
): RecentNoteRow[] {
  const byCreated = options.sortBy === "date"
  const stamp = (note: NoteSummaryDto) => new Date(byCreated ? note.createdAt : note.modifiedAt).getTime()

  const cutoff = options.now - options.days * 24 * 60 * 60 * 1000

  return notes
    .filter((note) => stamp(note) >= cutoff)
    // A new row has no name yet, so a list of them would say nothing.
    .filter((note) => !note.databaseId || (note.title.trim() !== "" && !options.places.hides(note)))
    .slice()
    .sort((left, right) => stamp(right) - stamp(left))
    .slice(0, options.limit)
    .map((note) => {
      // The date shown is the one the window was drawn on. The row then explains why it is listed.
      const date = options.formatDate(byCreated ? note.createdAt : note.modifiedAt, options.now)
      const path = note.databaseId ? "" : folderPath(folders, note.folderId)
      const title = note.title.trim()

      return {
        noteId: note.id,
        date,
        emoji: note.emoji ?? null,
        isDatabase: Boolean(note.pageDatabaseId),
        title: title === "" ? options.untitled : title,
        context: options.places.nameFor(note),
        // Uses U+00B7 and only appears when there is a folder.
        meta: path === "" ? date : `${path} · ${date}`,
      }
    })
}
