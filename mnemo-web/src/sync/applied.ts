import type { QueryClient } from "@tanstack/react-query"

import type { SyncAppliedEventData } from "@/events/types"
import { overviewKey } from "@/overview/api"
import { mapKey, mindmapKey } from "@/mindmap/api"
import { noteKey, notesKey } from "@/notes/api"
import { trashKey } from "@/trash/api"

/** Entity kinds as the host names them. */
export const SyncKind = {
  Note: "note",
  NoteFolder: "note-folder",
  Mindmap: "mindmap",
  Setting: "setting",
} as const

const FLASHCARD_PREFIX = "flashcard-"

/**
 * The ids of `kind` a run applied. `"all"` when the host only named the kind. Null when the kind was not
 * touched.
 */
export function appliedIds(event: SyncAppliedEventData, kind: string): readonly string[] | "all" | null {
  if (!event.kinds.includes(kind)) return null
  return event.ids[kind] ?? "all"
}

type Listener = (event: SyncAppliedEventData) => void

const listeners = new Set<Listener>()

/** For an open editor. It reloads its own item instead of having the cache replaced under it. */
export function onSyncApplied(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Refreshes what a sync run changed.
 *
 * Lists and summaries refetch. A single note or map is only marked stale. An open editor holds the version it
 * saves against. Replacing that copy with the remote one would let the next autosave overwrite the remote edit
 * instead of failing the version check. The note and map editors reload themselves through
 * {@link onSyncApplied}. Other readers load the new copy on their next mount.
 */
export function refreshAppliedChanges(
  event: SyncAppliedEventData,
  client: QueryClient,
  reloadSettings: () => Promise<void>,
): void {
  const touched = (kind: string) => event.kinds.includes(kind)
  const flashcards = event.kinds.some((kind) => kind.startsWith(FLASHCARD_PREFIX))

  if (touched(SyncKind.Note) || touched(SyncKind.NoteFolder)) {
    void client.invalidateQueries({ queryKey: notesKey, predicate: (query) => query.queryKey[1] !== "note" })
    staleEntities(client, appliedIds(event, SyncKind.Note), [...notesKey, "note"], noteKey)
  }

  if (touched(SyncKind.Mindmap)) {
    void client.invalidateQueries({ queryKey: mindmapKey, predicate: (query) => query.queryKey[1] !== "map" })
    staleEntities(client, appliedIds(event, SyncKind.Mindmap), [...mindmapKey, "map"], mapKey)
  }

  if (flashcards) {
    void client.invalidateQueries({ queryKey: ["flashcards"] })
    void client.invalidateQueries({ queryKey: overviewKey })
  }

  if (flashcards || touched(SyncKind.Note) || touched(SyncKind.Mindmap)) {
    void client.invalidateQueries({ queryKey: trashKey })
  }

  if (touched(SyncKind.Setting)) void reloadSettings()

  for (const listener of listeners) listener(event)
}

function staleEntities(
  client: QueryClient,
  ids: readonly string[] | "all" | null,
  root: readonly unknown[],
  key: (id: string) => readonly unknown[],
): void {
  if (ids === null) return
  if (ids === "all") {
    void client.invalidateQueries({ queryKey: root, refetchType: "none" })
    return
  }
  for (const id of ids) void client.invalidateQueries({ queryKey: key(id), refetchType: "none" })
}
