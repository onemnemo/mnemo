import { useSyncExternalStore } from "react"

import { queryOptions, replaceEqualDeep, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiFetchExpecting, apiSend, ApiError, jsonBody, retryUnlessMissing } from "@/api/client"
import { queryClient } from "@/app/query-client"
import type {
  CommitNoteChangeDto,
  CommitNoteContentDto,
  CreateNoteDto,
  NoteCommitResultDto,
  NoteDto,
  NoteFolderDto,
  NoteSummaryDto,
} from "@/api/types"
import { databaseListKey } from "@/databases/list"
import { invalidateLibrary } from "@/library/keys"
import { cachedSummary, databasesIn, movesNote, syncNoteEmptiness, syncNoteMetadata } from "@/notes/metadata-cache"
import { metadataUpdateOf, type NoteMetadataPatch } from "@/notes/note-metadata"
import { blocksJsonText } from "@/notes/model/wire"
import { requireSavedNotes } from "@/notes/save/before-mutation"
import type { TrashActionDto } from "@/trash/types"

// A move changes the order and breadcrumbs below it, so most writes invalidate the whole tree.
export const notesKey = ["notes"] as const
const LIST_STALE_MS = 5_000
export const noteListKey = [...notesKey, "list"] as const
export const noteFoldersKey = [...notesKey, "folders"] as const
export const noteKey = (id: string) => [...notesKey, "note", id] as const
// Every note write patches or invalidates this cache, so a remount within this time can skip the read.
const NOTE_STALE_MS = 5 * 60_000
// Long enough that a background tab is still cached when the user comes back.
const NOTE_GC_MS = 30 * 60_000

const importListeners = new Set<(client: QueryClient) => void>()

export function onNotesImported(listener: (client: QueryClient) => void): () => void {
  importListeners.add(listener)
  return () => {
    importListeners.delete(listener)
  }
}

// An import can overwrite notes this window holds. Closed bodies are dropped so a reopen reads the new
// text. Open editors are told after the refetch.
export async function refreshNotesAfterImport(client: QueryClient): Promise<void> {
  // A predicate rather than type "inactive" because a disabled observer still holds its query.
  client.removeQueries({ queryKey: [...notesKey, "note"], predicate: (query) => query.getObserversCount() === 0 })
  await client.invalidateQueries({ queryKey: notesKey })
  for (const listener of [...importListeners]) {
    try {
      listener(client)
    } catch (error) {
      console.error("[notes] an import listener failed", error)
    }
  }
}

/** Refetches the tree and the summaries. Open notes keep the bodies their own editors hold. */
export function invalidateNoteLibrary(client: QueryClient): Promise<void> {
  // A database is hidden and shown with its host note. A page database takes that note's title.
  void client.invalidateQueries({ queryKey: databaseListKey })
  return client.invalidateQueries({ queryKey: notesKey, predicate: (query) => query.queryKey[1] !== "note" })
}

/** Refetches one note after its title or other metadata changed elsewhere. */
export function invalidateNote(client: QueryClient, id: string): Promise<void> {
  return client.invalidateQueries({ queryKey: noteKey(id) })
}

/**
 * Copies what the refetched list says about an open note onto its header. Reads the note again if the copy is not
 * possible.
 */
export function followListedNote(client: QueryClient, id: string): void {
  if (!syncNoteMetadata(client, noteListKey, noteKey(id), id)) void invalidateNote(client, id)
}

/** The stored version of a note, or null when the library no longer lists it. Shares the list fetch. */
export async function fetchStoredNoteVersion(client: QueryClient, id: string): Promise<number | null> {
  const list = await client.fetchQuery(noteListQueryOptions({ staleTime: 0 }))
  return list.find((note) => note.id === id)?.ver ?? null
}

/** Forgets every cached note nobody is showing. */
export function dropAllIdleNotes(client: QueryClient): void {
  client.removeQueries({ queryKey: [...notesKey, "note"], type: "inactive" })
}

/** Forgets a cached note nobody is showing. The next open reads what is stored now. */
export function dropIdleNote(client: QueryClient, id: string): void {
  client.removeQueries({ queryKey: noteKey(id), type: "inactive" })
}

function noteListQueryOptions(options: { enabled?: boolean; staleTime?: number } = {}) {
  return queryOptions<NoteSummaryDto[], ApiError>({
    queryKey: noteListKey,
    queryFn: () => apiFetch<NoteSummaryDto[]>("/notes"),
    enabled: options.enabled,
    staleTime: options.staleTime ?? LIST_STALE_MS,
  })
}

export function useNotesQuery(enabled = true, options: { staleTime?: number } = {}) {
  return useQuery(noteListQueryOptions({ enabled, staleTime: options.staleTime }))
}

/**
 * The database a note is the page of. Null when the note is not one. Undefined while the list is not loaded. Reads
 * the cached list and never fetches it.
 */
export function usePageDatabaseId(id: string): string | null | undefined {
  return useQuery({
    ...noteListQueryOptions({ enabled: false }),
    select: (list) => {
      const note = list.find((entry) => entry.id === id)
      return note && (note.pageDatabaseId ?? null)
    },
  }).data
}

export function useNoteFoldersQuery() {
  return useQuery<NoteFolderDto[], ApiError>({
    queryKey: noteFoldersKey,
    queryFn: () => apiFetch<NoteFolderDto[]>("/note-folders"),
  })
}

// Every content save raises the version and the blocks of two versions are not compared. On a long note that
// comparison stalls typing.
export function shareNote(before: unknown, after: unknown): unknown {
  const old = before as NoteDto | undefined
  const next = after as NoteDto
  if (!old || old.ver === next.ver) return replaceEqualDeep(before, after)
  return { ...replaceEqualDeep({ ...old, blocks: null }, { ...next, blocks: null }), blocks: next.blocks }
}

// Kept under its own key because the list has no bodies.
export function noteQueryOptions(id: string | undefined) {
  return queryOptions<NoteDto, ApiError>({
    queryKey: noteKey(id ?? ""),
    structuralSharing: shareNote,
    queryFn: () => apiFetch<NoteDto>(`/notes/${id!}`),
    enabled: Boolean(id),
    staleTime: NOTE_STALE_MS,
    gcTime: NOTE_GC_MS,
    retry: retryUnlessMissing,
  })
}

export function useNoteQuery(id: string | undefined) {
  return useQuery(noteQueryOptions(id))
}

function useNotesMutation<TArgs, TResult = unknown>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    onSuccess: () => {
      invalidateLibrary(client)
      return client.invalidateQueries({ queryKey: notesKey })
    },
  })
}

// One write at a time. Each one starts from what the previous one stored.
const metadataScope = { id: "note-metadata" }

// For writes that change only the lists and the page header. The refreshed list entry is copied onto
// the open note instead of downloading its body again. A move refreshes everything.
function useNoteMetadataMutation<TArgs extends { id: string }>(
  mutationFn: (args: TArgs) => Promise<unknown>,
  moves: (cached: NoteSummaryDto | undefined, args: TArgs) => boolean = () => false,
) {
  const client = useQueryClient()
  return useMutation<unknown, ApiError, TArgs>({
    mutationFn,
    scope: metadataScope,
    onSuccess: async (_result, args) => {
      invalidateLibrary(client)
      const cached = cachedSummary(client, noteListKey, args.id)
      if (moves(cached, args)) return client.invalidateQueries({ queryKey: notesKey })
      await client.invalidateQueries({ queryKey: noteListKey })
      if (!syncNoteMetadata(client, noteListKey, noteKey(args.id), args.id)) {
        await client.invalidateQueries({ queryKey: noteKey(args.id) })
      }
    },
  })
}

/**
 * The note list from the cache when it is fresh. Otherwise reads it once. For a caller that must not wait for a
 * retry.
 */
export function readNoteListOnce(): Promise<NoteSummaryDto[]> {
  return queryClient.fetchQuery({ ...noteListQueryOptions(), retry: false })
}

export async function readNoteSummary(id: string): Promise<NoteSummaryDto | undefined> {
  const list = await queryClient.fetchQuery(noteListQueryOptions())
  return list.find((note) => note.id === id)
}

export function useCreateNote() {
  return useNotesMutation((body: CreateNoteDto) => apiFetch<NoteDto>("/notes", jsonBody(body)))
}

// A node view cannot hold a hook. These read the cache that useNotesQuery fills.
export function noteListLoaded(): boolean {
  return queryClient.getQueryData<NoteSummaryDto[]>(noteListKey) !== undefined
}

export function readCachedNoteTitle(id: string): string | undefined {
  return cachedSummary(queryClient, noteListKey, id)?.title
}

export function readCachedNoteEmoji(id: string): string | undefined {
  return cachedSummary(queryClient, noteListKey, id)?.emoji ?? undefined
}

/** Whether a note is the page of a database. Only as current as the loaded note list. */
export function readCachedIsDatabasePage(id: string): boolean {
  return Boolean(cachedSummary(queryClient, noteListKey, id)?.pageDatabaseId)
}

/** The database a note is a row of. Only as current as the loaded note list. */
export function readCachedNoteDatabase(id: string): string | undefined {
  return cachedSummary(queryClient, noteListKey, id)?.databaseId ?? undefined
}

// Fires on every list write so a card built before the fetch can redraw.
export function subscribeToNoteList(listener: () => void): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey
    if (key[0] === noteListKey[0] && key[1] === noteListKey[1]) listener()
  })
}

// Not a hook so the slash menu can await it before writing the block.
export async function createChildNote(parentNoteId: string): Promise<string> {
  const parent = cachedSummary(queryClient, noteListKey, parentNoteId)
  const created = await apiFetch<NoteDto>(
    "/notes",
    jsonBody({ parentNoteId: parentNoteId || null, folderId: parent?.folderId ?? null } satisfies CreateNoteDto),
  )
  invalidateLibrary(queryClient)
  await queryClient.invalidateQueries({ queryKey: notesKey })
  return created.id
}

/** The newest metadata this window has. The list is behind the open note while a row is being renamed. */
async function newestSummary(client: QueryClient, id: string): Promise<NoteSummaryDto | undefined> {
  const open = client.getQueryState<NoteDto>(noteKey(id))
  if (open?.data && !open.isInvalidated) return open.data
  return (await client.fetchQuery(noteListQueryOptions())).find((note) => note.id === id)
}

// The endpoint replaces all metadata. The rest of the record is filled in when the write is sent.
export function useUpdateNoteMetadata() {
  const client = useQueryClient()
  return useNoteMetadataMutation(async ({ id, ...patch }: NoteMetadataPatch & { id: string }) => {
    const note = await newestSummary(client, id)
    if (!note) return
    const { id: _id, ...body } = metadataUpdateOf(note, patch)
    await apiSend(`/notes/${id}/metadata`, jsonBody(body, "PUT"))
  }, movesNote)
}

export function useRenameNote() {
  return useNoteMetadataMutation(({ id, title }: { id: string; title: string }) =>
    apiSend(`/notes/${id}/title`, jsonBody({ title }, "PUT")),
  )
}

// The host applies tag changes to stored tags. A slightly old snapshot is safe.
export function useEditNoteTags() {
  return useNoteMetadataMutation(({ id, ...body }: { id: string; add?: string[]; remove?: string[] }) =>
    apiSend(`/notes/${id}/tags`, jsonBody(body)),
  )
}

// A 409 carries the stored version and is returned instead of thrown. Keep requestId stable across retries. A
// retry after a lost response is then not a conflict.
export function commitNoteContent(id: string, body: CommitNoteContentDto): Promise<NoteCommitResultDto> {
  return apiFetchExpecting<NoteCommitResultDto>(`/notes/${id}/content`, [409], {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: commitBodyText(body),
  }).then((response) => response.data)
}

// The blocks come from serializeBlocks. The text of each unchanged block is reused.
function commitBodyText(body: CommitNoteContentDto): string {
  return `{"baseVer":${JSON.stringify(body.baseVer)},"requestId":${JSON.stringify(body.requestId)},"blocks":${blocksJsonText(body.blocks)}}`
}

/** Sends only the blocks an edit changed. A 409 carries Stale or Mismatch. */
function commitNoteChange(id: string, body: CommitNoteChangeDto): Promise<NoteCommitResultDto> {
  return apiFetchExpecting<NoteCommitResultDto>(`/notes/${id}/content/changes`, [409], jsonBody(body)).then((response) => response.data)
}

const savingNotes = new Set<string>()
const savingListeners = new Set<() => void>()

function setNoteSaving(id: string, saving: boolean): void {
  if (saving === savingNotes.has(id)) return
  if (saving) savingNotes.add(id)
  else savingNotes.delete(id)
  savingListeners.forEach((listener) => listener())
}

export function isNoteSaving(id: string): boolean {
  return savingNotes.has(id)
}

function subscribeNoteSaving(listener: () => void): () => void {
  savingListeners.add(listener)
  return () => savingListeners.delete(listener)
}

export function useNoteSaving(id: string): boolean {
  return useSyncExternalStore(subscribeNoteSaving, () => savingNotes.has(id))
}

type SavedBlocks = (before: NoteDto) => unknown[] | null

export function useNoteContentCommitter() {
  const client = useQueryClient()
  return (id: string, body: CommitNoteContentDto): Promise<NoteCommitResultDto> =>
    commitAndCache(client, id, () => commitNoteContent(id, body), () => body.blocks)
}

export function useNoteChangeCommitter() {
  const client = useQueryClient()
  return (id: string, body: CommitNoteChangeDto): Promise<NoteCommitResultDto> =>
    commitAndCache(client, id, () => commitNoteChange(id, body), (before) => {
      if (before.ver !== body.baseVer || !before.blocks) return null
      // A block that only moved keeps its old order number here. The editor numbers blocks by place when it saves
      // and the host stores the new numbers.
      const blocks = [...before.blocks.slice(0, body.from), ...body.blocks, ...before.blocks.slice(body.from + body.removed)]
      return blocks.length === body.count ? blocks : null
    })
}

// Reopening the note reads this cache. It must hold the latest text.
async function commitAndCache(
  client: QueryClient,
  id: string,
  send: () => Promise<NoteCommitResultDto>,
  savedBlocks: SavedBlocks,
): Promise<NoteCommitResultDto> {
  setNoteSaving(id, true)
  let result: NoteCommitResultDto
  try {
    result = await send()
  } catch (error) {
    // The host may have saved before the failure and the cache may be out of date.
    markNoteStale(client, id)
    throw error
  } finally {
    setNoteSaving(id, false)
  }
  if (result.outcome === "Applied" || result.outcome === "AlreadyApplied") {
    const before = client.getQueryState(noteKey(id))
    // Another write requested a fresh read. That read's metadata may be newer than what is cached.
    const unsure = before?.isInvalidated === true || (before !== undefined && before.fetchStatus !== "idle")
    const cached = client.getQueryData<NoteDto>(noteKey(id))
    const blocks = cached ? savedBlocks(cached) : null
    if (cached && !blocks) {
      // The cache holds another version. The saved text cannot be worked out from it.
      markNoteStale(client, id)
      return result
    }
    // A read in flight may hold the text from before this save and would overwrite it.
    void client.cancelQueries({ queryKey: noteKey(id), exact: true })
    // The host runs on this machine. Its save time matches this clock.
    const modifiedAt = new Date().toISOString()
    client.setQueryData<NoteDto>(noteKey(id), (previous) =>
      previous && blocks ? { ...previous, blocks, ver: result.ver, modifiedAt } : previous,
    )
    if (blocks && syncNoteEmptiness(client, noteListKey, id, blocks)) invalidateLibrary(client)
    // A note is the page of a database only while it holds its block.
    if (blocks && cached?.blocks && databasesIn(blocks) !== databasesIn(cached.blocks)) {
      void client.invalidateQueries({ queryKey: noteListKey, exact: true })
      invalidateLibrary(client)
    }
    // Setting the data cleared the stale mark. Restoring it makes an open note read again after the save.
    if (unsure) void client.invalidateQueries({ queryKey: noteKey(id), exact: true })
  } else {
    // The stored note differs from the cache. The next open reads it.
    markNoteStale(client, id)
  }
  return result
}

// Sends no request. A read already in flight is cancelled because it would clear the mark when it finishes.
function markNoteStale(client: QueryClient, id: string): void {
  void client.cancelQueries({ queryKey: noteKey(id), exact: true })
  void client.invalidateQueries({ queryKey: noteKey(id), exact: true, refetchType: "none" })
}

/** The host copies the stored page together with its databases and subpages. */
export function useDuplicateNote() {
  return useNotesMutation(async ({ id, title }: { id: string; title: string }) => {
    await requireSavedNotes({ noteIds: [id] })
    return apiFetch<NoteDto>(`/notes/${encodeURIComponent(id)}/duplicate`, jsonBody({ title }))
  })
}

export function useDeleteNote() {
  return useNotesMutation(async (id: string) => {
    // The pages below the note are deleted with it. Any of them can be open with unsaved text.
    await requireSavedNotes({ noteIds: [id] })
    return apiFetch<TrashActionDto>(`/notes/${id}`, { method: "DELETE" })
  })
}

