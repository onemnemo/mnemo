import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"

import type { DatabaseListItemDto, NoteSummaryDto } from "@/api/types"
import { useT } from "@/i18n/useT"

import { databaseListQueryOptions } from "./list"

export interface DatabasePlace {
  id: string
  title: string
  hostNoteId: string
  /** True when the host note is the database's own page. They share one title. */
  page: boolean
  live: boolean
  updatedAt: string
}

export interface DatabasePlaces {
  list: readonly DatabasePlace[]
  /** Undefined for other notes and before the databases load. */
  nameFor: (note: { databaseId?: string | null }) => string | undefined
  /** True for a row whose database is not shown anywhere. */
  hides: (note: { databaseId?: string | null }) => boolean
}

const NO_PLACES: DatabasePlaces = { list: [], nameFor: () => undefined, hides: () => false }

export function buildPlaces(
  databases: readonly DatabaseListItemDto[],
  notes: readonly Pick<NoteSummaryDto, "id" | "title">[],
  untitled: string,
): DatabasePlaces {
  if (databases.length === 0) return NO_PLACES
  const titles = new Map(notes.map((note) => [note.id, note.title]))
  const list = databases.map((database): DatabasePlace => {
    const page = database.placement === "page"
    // The note list gets host renames and deletes sooner than the database list does.
    const title = page ? (titles.get(database.hostNoteId) ?? database.title) : database.title
    return {
      id: database.id,
      title: title.trim() || untitled,
      hostNoteId: database.hostNoteId,
      page,
      live: database.isLive && titles.has(database.hostNoteId),
      updatedAt: database.updatedAt,
    }
  })
  const byId = new Map(list.map((place) => [place.id, place]))
  const placeOf = (note: { databaseId?: string | null }) => (note.databaseId ? byId.get(note.databaseId) : undefined)
  return {
    list,
    nameFor: (note) => placeOf(note)?.title,
    hides: (note) => placeOf(note)?.live === false,
  }
}

const NONE: readonly DatabaseListItemDto[] = []

/**
 * The databases of the rows in the note list. Pass the whole list because a database is hidden without its
 * host note. By default they are only fetched if the list has a row.
 */
export function useDatabasePlaces(notes: readonly NoteSummaryDto[] | undefined, wanted?: boolean): DatabasePlaces {
  const t = useT()
  const hasRows = useMemo(() => wanted ?? notes?.some((note) => note.databaseId) ?? false, [wanted, notes])
  const databases = useQuery({ ...databaseListQueryOptions(), enabled: hasRows }).data
  const untitled = t("NotesEditor", "DatabaseUntitled")
  return useMemo(() => buildPlaces((notes && databases) ?? NONE, notes ?? [], untitled), [databases, notes, untitled])
}
