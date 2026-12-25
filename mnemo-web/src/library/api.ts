import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError, jsonBody } from "@/api/client"
import { dropAllIdleNotes, invalidateNoteLibrary, readNoteSummary } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import { saveOpenNotes } from "@/notes/save/open-note"
import type { TrashActionDto } from "@/trash/types"

import { invalidateLibrary, libraryItemsKey, libraryKey } from "./keys"
import { effectiveParentId } from "./tree-model"
import type { QueryClient } from "@tanstack/react-query"
import type { LibraryFolder, LibraryItem } from "./types"

const foldersKey = [...libraryKey, "folders"] as const
// Every write that changes how an item shows or where it sits invalidates the library key.
const LIBRARY_STALE_MS = 5 * 60_000

interface LibraryData {
  folders: LibraryFolder[]
  items: LibraryItem[]
  loading: boolean
  failed: boolean
  retry: () => void
}

export function useLibraryData(): LibraryData {
  const folders = useQuery<LibraryFolder[], ApiError>({
    queryKey: foldersKey,
    queryFn: () => apiFetch<LibraryFolder[]>("/library/folders"),
    staleTime: LIBRARY_STALE_MS,
  })
  const items = useQuery<LibraryItem[], ApiError>({
    queryKey: libraryItemsKey,
    queryFn: () => apiFetch<LibraryItem[]>("/library/items"),
    staleTime: LIBRARY_STALE_MS,
  })
  return {
    folders: folders.data ?? EMPTY_FOLDERS,
    items: items.data ?? EMPTY_ITEMS,
    loading: folders.isPending || items.isPending,
    failed: folders.isError || items.isError,
    retry: () => {
      if (folders.isError) void folders.refetch()
      if (items.isError) void items.refetch()
    },
  }
}

const EMPTY_FOLDERS: LibraryFolder[] = []
const EMPTY_ITEMS: LibraryItem[] = []

// Note, deck and map queries are separate and must refresh too. This also reads open notes and open card forms again.
function refreshAfterFolderWrite(client: QueryClient): void {
  invalidateLibrary(client)
  for (const queryKey of [["notes"], ["flashcards"], ["mindmap"]]) void client.invalidateQueries({ queryKey })
}

/** For a folder write made outside this window. The body of an open note is left to its editor. */
export function refreshAfterOutsideFolderWrite(client: QueryClient): void {
  invalidateLibrary(client)
  dropAllIdleNotes(client)
  void invalidateNoteLibrary(client)
  for (const queryKey of [["flashcards"], ["mindmap"]]) void client.invalidateQueries({ queryKey })
}

export function useCreateLibraryFolder() {
  const client = useQueryClient()
  return useMutation<LibraryFolder, ApiError, { name: string; parentId: string | null }>({
    mutationFn: (body) => apiFetch<LibraryFolder>("/library/folders", jsonBody(body)),
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

// A missing parent moves the folder to the root.
export interface FolderWrite {
  id: string
  name?: string
  parentId: string | null
  order?: number
}

function writeFolder({ id, ...body }: FolderWrite): Promise<void> {
  return apiSend(`/library/folders/${id}`, jsonBody(body, "PUT"))
}

export function useDeleteLibraryFolder() {
  const client = useQueryClient()
  return useMutation<TrashActionDto, ApiError, string>({
    mutationFn: async (id) => {
      // A page in the folder can be open with text not saved yet.
      await saveOpenNotes()
      return apiFetch<TrashActionDto>(`/library/folders/${id}`, { method: "DELETE" })
    },
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

export function useRenameLibraryFolder() {
  const client = useQueryClient()
  return useMutation<void, ApiError, { folder: LibraryFolder; name: string }>({
    mutationFn: ({ folder, name }) => {
      const cached = client.getQueryData<LibraryFolder[]>(foldersKey)
      const parentId = cached ? effectiveParentId(folder, new Set(cached.map((other) => other.id))) : folder.parentId
      return writeFolder({ id: folder.id, name, parentId })
    },
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

// Maps have no stored position. They only change folder.
export interface ItemMove {
  kind: LibraryItem["kind"]
  id: string
  folderId: string | null
  order: number
}

async function writeItemMove(move: ItemMove): Promise<void> {
  if (move.kind === "deck") {
    await apiSend(`/decks/${move.id}/move`, jsonBody({ folderId: move.folderId, sortOrder: move.order }))
  } else if (move.kind === "map") {
    await apiSend(`/mindmaps/${encodeURIComponent(move.id)}/folder`, jsonBody({ folderId: move.folderId }, "PUT"))
  } else {
    const note = await readNoteSummary(move.id)
    if (!note) return
    const { id, ...body } = metadataUpdateOf(note, { folderId: move.folderId, order: move.order })
    await apiSend(`/notes/${id}/metadata`, jsonBody(body, "PUT"))
  }
}

export interface LibraryMovePlan {
  folderWrites: FolderWrite[]
  itemMoves: ItemMove[]
}

// A refetch mid batch would show an order the server never had.
export function useApplyLibraryMove() {
  const client = useQueryClient()
  return useMutation<void, ApiError, LibraryMovePlan>({
    mutationFn: async ({ folderWrites, itemMoves }) => {
      for (const write of folderWrites) await writeFolder(write)
      for (const move of itemMoves) await writeItemMove(move)
    },
    onSettled: () => refreshAfterFolderWrite(client),
    meta: { silentError: true },
  })
}
