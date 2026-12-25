import type { QueryClient } from "@tanstack/react-query"

import { parseBlocks } from "@/notes/model/wire"
import type { NoteMetadataPatch } from "@/notes/note-metadata"
import type { NoteDto, NoteSummaryDto } from "@/api/types"

// The fields a metadata write can change. Ver, sid and the body are left out because a metadata write
// keeps the version and autosave edits against the body it holds.
type MetadataFields = Pick<
  NoteSummaryDto,
  "title" | "emoji" | "cover" | "coverCrop" | "tags" | "isFavorite" | "folderId" | "parentNoteId" | "order" | "modifiedAt"
>

function metadataOf(summary: NoteSummaryDto): MetadataFields {
  return {
    title: summary.title,
    emoji: summary.emoji,
    cover: summary.cover,
    coverCrop: summary.coverCrop,
    tags: summary.tags,
    isFavorite: summary.isFavorite,
    folderId: summary.folderId,
    parentNoteId: summary.parentNoteId,
    order: summary.order,
    modifiedAt: summary.modifiedAt,
  }
}

/** One note's entry in the cached list. */
export function cachedSummary(client: QueryClient, listKey: readonly unknown[], id: string): NoteSummaryDto | undefined {
  return client.getQueryData<NoteSummaryDto[]>(listKey)?.find((note) => note.id === id)
}

/** Agrees with IsEmptyBody in Mnemo.Core/Models/NoteSummary.cs. */
function isEmptyBody(blocks: unknown[]): boolean {
  if (blocks.length > 1) return false
  const [only] = parseBlocks(blocks)
  if (!only) return true
  return (
    only.type === "Text" && !only.children?.length && only.spans.every((span) => span.kind === "text" && !span.text.trim())
  )
}

/** Saves do not refetch the list. Its page icon is corrected here. Returns whether it changed. */
export function syncNoteEmptiness(client: QueryClient, listKey: readonly unknown[], id: string, blocks: unknown[]): boolean {
  const cached = cachedSummary(client, listKey, id)
  const isEmpty = isEmptyBody(blocks)
  if (!cached || cached.isEmpty === undefined || cached.isEmpty === isEmpty) return false
  client.setQueryData<NoteSummaryDto[]>(listKey, (list) => list?.map((note) => (note.id === id ? { ...note, isEmpty } : note)), {
    updatedAt: client.getQueryState(listKey)?.dataUpdatedAt,
  })
  return true
}

/** The databases in a stored body in order, joined to one text to compare. */
export function databasesIn(blocks: readonly unknown[]): string {
  let ids = ""
  for (const block of blocks as readonly { type?: unknown; payload?: { databaseId?: unknown } | null; children?: unknown }[]) {
    if (block.type === "Database") ids += `${String(block.payload?.databaseId)} `
    if (Array.isArray(block.children) && block.children.length > 0) ids += databasesIn(block.children)
  }
  return ids
}

/** Whether a metadata write moves the note. A move reshapes folders, order and breadcrumbs. */
export function movesNote(cached: NoteSummaryDto | undefined, write: NoteMetadataPatch): boolean {
  if (!cached) return true
  return (
    (write.folderId !== undefined && write.folderId !== cached.folderId) ||
    (write.parentNoteId !== undefined && write.parentNoteId !== cached.parentNoteId) ||
    (write.order !== undefined && write.order !== cached.order)
  )
}

/**
 * Copies one note's metadata from the refreshed list onto its cached body. The open page then shows
 * the new metadata without downloading the body again.
 *
 * Returns false when the list or the cached body may be out of date. The caller then refetches the body.
 */
export function syncNoteMetadata(
  client: QueryClient,
  listKey: readonly unknown[],
  bodyKey: readonly unknown[],
  id: string,
): boolean {
  const body = client.getQueryState<NoteDto>(bodyKey)
  if (!body) return true
  // A body read in flight or paused may have read the row before the write and would overwrite the copy.
  if (body.fetchStatus !== "idle") return false
  if (body.data === undefined) return true
  // Copying now would cancel the fresh read that an earlier write asked for.
  if (body.isInvalidated) return false
  // A list nobody watches is only marked stale by the invalidation and still holds the old rows.
  const list = client.getQueryState(listKey)
  if (list?.status !== "success" || list.isInvalidated || list.fetchStatus === "fetching") return false
  const summary = cachedSummary(client, listKey, id)
  if (!summary) return false
  // Keeps the body's own read time so an old body does not look newly read.
  client.setQueryData<NoteDto>(bodyKey, (previous) => (previous ? { ...previous, ...metadataOf(summary) } : previous), {
    updatedAt: body.dataUpdatedAt,
  })
  return true
}
